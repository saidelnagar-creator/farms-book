// حسابات المزارع والدورات — دوال خالصة من الحالة (لا DOM ولا تخزين). حساب واحد لكل الدورات معاً لأن القيد
// الواحد ممكن يتقسم على أكثر من دورة (فاتورة علف لكذا مزرعة، تربية مشتركة، بيع مجمّع، دفعة شريك على كذا دورة).
//
// المفاهيم:
//  • كل قيد فلوس (مصروف/بيع) له «تقسيم» allocs: [{cycleId, amount, qty?, personId?}] مجموعه = المبلغ.
//    personId في سطر التقسيم = المبلغ كله على شريك بعينه (مثلاً تمن طيور شريك داخل جديد).
//  • نصيب كل شريك من سطر التقسيم = المبلغ × حصته السارية في التاريخ المعتبر للقيد (effectiveDate).
//  • رصيد الشريك في الدورة (ما تدين به الدورة له) = ما دفعه − ما استلمه ± نقل الرصيد + نصيبه من (المبيعات − المصروفات).
//  • نقدية الدورة = دفعات الشركاء − ما استلموه + المحصَّل من المبيعات − المدفوع من المصروفات (الآجل يُنسب للدورة
//    بأقدم فاتورة أولاً). صافي أصول الدورة = النقدية + ليها عند التجار − عليها للموردين = مجموع أرصدة الشركاء (ثابت مختبَر).
//  • المراحل بشهر الحساب للبياض: قبل البشاير تربية؛ من البشاير حتى أول شهر منتظم فترة البشاير؛ بعدها شهور منتظمة.
//    التربية + البشاير = التأسيس (رأس المال). التسمين: الدورة كلها كتلة واحدة (تأسيس) ونتيجتها عند البيع.
import { activeEntries, entity, listEntities } from '../../engine.js';
import { QTY, mulDiv, splitByWeights } from '../../money.js';
import { addDays, addMonths, cmp, daysBetween, daysInMonth, lastDayOf, monthsRange, todayISO, ymOf } from '../../util.js';
import { DECISION_RULES, EGGS_PER_TRAY, KG_PER_UNIT, PRICE_CHECK } from './config.js';
import { effectiveDate, sharesAt, sortShares, splitByStakes } from './shares-math.js';

export const scopeOf = (cycleId) => `cycle:${cycleId}`;
const byDate = (a, b) => cmp(a.date, b.date) || cmp(a.ts || '', b.ts || '');
export const kgPerUnit = (unit) => KG_PER_UNIT[(unit || '').trim()] ?? null;
// كمية سطر التقسيم: كمية القيد لو سطر واحد، وإلا كمية السطر.
export const allocQty = (e, a, key = 'qty') => (e.allocs.length === 1 ? e[key] || 0 : a[key] || 0);

const memo = new WeakMap();
export function farmData(state, today = todayISO()) {
  const m = memo.get(state);
  if (m && m.version === state.version && m.today === today) return m.data;
  const data = computeAll(state, today);
  memo.set(state, { version: state.version, today, data });
  return data;
}
export const cycleData = (state, cycleId, today = todayISO()) => farmData(state, today).cycles.get(cycleId) || null;

const blankFeed = () => ({ qty: 0, amount: 0, qtyAmount: 0, entries: 0, used: 0 });
const blankCat = () => ({ amount: 0, qty: 0, qtyAmount: 0, entries: 0, noQty: 0 });
const blankMonth = (month) => ({
  month,
  phase: 'rearing',
  pre: true,
  lay: false,
  closed: false,
  closedInfo: null,
  count: 0,
  sales: 0,
  capSales: 0, // مبيعات رأسمالية (رصيد سابق، أو معلَّمة رأسمالي) — لا تدخل ربح الشهر
  eggs: { qty: 0, amount: 0, byGrade: {} },
  birds: { qty: 0, weight: 0, amount: 0, weightAmount: 0 }, // weightAmount: مبلغ المبيع اللي له وزن (لسعر الكيلو)
  manure: { qty: 0, amount: 0 },
  bags: { qty: 0, amount: 0 },
  other: { amount: 0 },
  byCategory: {},
  expenses: 0,
  capExpenses: 0,
  opExpenses: 0,
  opRevenue: 0,
  capRevenue: 0,
  opNet: 0,
  capNet: 0,
  byPerson: {}, // personId → نصيبه من نتيجة الشهر
  deaths: 0,
  culls: 0, // الفرز: طيور اتشالت من القطيع (من اليومية)
  producedTrays: 0,
  producedByGrade: {}, // gradeId → أطباق (من اليومية لو اتسجلت بالأنواع)
  producedDays: 0, // أيام يغطيها تسجيل الإنتاج (التسجيل الأسبوعي = 7 أيام)
  feedLogged: 0,
  feedLoggedDays: 0,
  feedByType: {}, // typeId ('' = غير محدد) → { qty, amount, qtyAmount, used } شراء واستهلاك مسجل
  weightSamples: [],
  days: 0,
  birdsStart: 0,
  birdsEnd: 0,
  unallocated: 0,
});

function newCycle(cycle) {
  return {
    cycle,
    id: cycle.id,
    entries: [],
    shares: [],
    months: new Map(),
    people: new Map(),
    birdEvents: [],
    counts: { birds: [], feed: [] },
    logs: [],
    feedBuys: [],
    cash: { partnersIn: 0, partnersOut: 0, salesCollected: 0, expensesPaid: 0, partyCollected: 0, partyPaid: 0, total: 0 },
    ap: 0,
    ar: 0,
    unallocated: 0,
  };
}

function personOf(C, id) {
  let p = C.people.get(id);
  if (!p) C.people.set(id, (p = { personId: id, paidIn: 0, paidOut: 0, transIn: 0, transOut: 0, results: 0, charged: 0, position: 0, share: null, everStake: false }));
  return p;
}

function monthOf(C, m) {
  let r = C.months.get(m);
  if (!r) C.months.set(m, (r = blankMonth(m)));
  return r;
}

function phaseFn(cycle) {
  if (cycle.kind === 'broiler') return () => 'rearing';
  const layMonth = cycle.layStart ? ymOf(cycle.layStart) : null;
  return (m) => (cycle.settleFrom && m >= cycle.settleFrom ? 'regular' : layMonth && m >= layMonth ? 'lay' : 'rearing');
}

function party(parties, id) {
  let p = parties.get(id);
  if (!p) parties.set(id, (p = { personId: id, invoices: [], pays: [], ap: 0, ar: 0, apTotal: 0, arTotal: 0, paid: 0, collected: 0, advanceAp: 0, advanceAr: 0, net: 0 }));
  return p;
}

export function computeAll(state, today = todayISO()) {
  const cycles = new Map();
  for (const c of listEntities(state, 'cycle', { archived: true })) cycles.set(c.id, newCycle(c));
  const entries = activeEntries(state).slice().sort(byDate);
  const parties = new Map();
  const invoices = [];
  const general = { cash: 0, cashCounts: [] };

  for (const e of entries) if (e.kind === 'shares' && cycles.has(e.cycleId)) cycles.get(e.cycleId).shares.push(e);
  for (const C of cycles.values()) {
    C.shares = sortShares(C.shares);
    for (const s of C.shares) for (const st of s.stakes) personOf(C, st.personId).everStake = true;
    C.phaseOf = phaseFn(C.cycle);
    C.birdEvents.push({ date: C.cycle.startDate, delta: (C.cycle.birds || 0) * QTY, kind: 'start' });
  }
  const touch = (C, e) => {
    if (C.entries[C.entries.length - 1] !== e) C.entries.push(e);
  };

  const money = (e, sign) => {
    const m = e.month || ymOf(e.date);
    const eff = effectiveDate(e);
    const credit = e.partyId ? e.amount - (e.paid ?? 0) : 0;
    const creditParts = credit ? splitByWeights(credit, e.allocs.map((a) => a.amount)) : e.allocs.map(() => 0);
    const pieces = [];
    e.allocs.forEach((a, i) => {
      const C = cycles.get(a.cycleId);
      if (!C) return;
      touch(C, e);
      const R = monthOf(C, m);
      R.count++;
      const pre = C.phaseOf(m) !== 'regular';
      const q = allocQty(e, a);
      if (sign < 0) {
        R.expenses += a.amount;
        if (e.capital || pre) R.capExpenses += a.amount;
        else R.opExpenses += a.amount;
        const c = (R.byCategory[e.category] ||= blankCat());
        c.amount += a.amount;
        c.entries++;
        if (q) {
          c.qty += q;
          c.qtyAmount += a.amount;
          if (e.category === 'feed') C.feedBuys.push({ date: e.date, qty: q, feedType: e.feedType || '' });
        } else c.noQty++;
        if (e.category === 'feed') {
          const t = (R.feedByType[e.feedType || ''] ||= blankFeed());
          t.amount += a.amount;
          t.entries++;
          if (q) {
            t.qty += q;
            t.qtyAmount += a.amount;
          }
        }
        C.cash.expensesPaid += a.amount - creditParts[i];
      } else {
        R.sales += a.amount;
        if (e.capital || e.product === 'opening') R.capSales += a.amount;
        const prod = e.product;
        if (prod === 'eggs') {
          R.eggs.qty += q;
          R.eggs.amount += a.amount;
          const g = (R.eggs.byGrade[e.grade] ||= { qty: 0, amount: 0 });
          g.qty += q;
          g.amount += a.amount;
        } else if (prod === 'birds') {
          const w = allocQty(e, a, 'weight');
          R.birds.qty += q;
          R.birds.weight += w;
          R.birds.amount += a.amount;
          if (w) R.birds.weightAmount += a.amount;
          // الفرزة المتسجلة في اليومية اتخصمت من العدد وقتها، فبيعها ما يخصمش تاني.
          if (q && !e.culled) C.birdEvents.push({ date: e.date, delta: -q, kind: 'sold' });
        } else if (R[prod]) {
          R[prod].amount += a.amount;
          if (q) R[prod].qty = (R[prod].qty || 0) + q;
        } else R.other.amount += a.amount;
        C.cash.salesCollected += a.amount - creditParts[i];
      }
      const parts = a.personId ? [{ personId: a.personId, amount: a.amount }] : splitByStakes(a.amount, sharesAt(C.shares, eff)?.stakes);
      if (!parts.length) {
        C.unallocated += sign * a.amount;
        R.unallocated += sign * a.amount;
      }
      for (const p of parts) {
        const P = personOf(C, p.personId);
        P.results += sign * p.amount;
        if (a.personId) P.charged += sign * p.amount;
        R.byPerson[p.personId] = (R.byPerson[p.personId] || 0) + sign * p.amount;
      }
      if (creditParts[i]) pieces.push({ cycleId: a.cycleId, amount: creditParts[i], left: creditParts[i] });
    });
    if (credit > 0) invoices.push({ partyId: e.partyId, dir: sign < 0 ? 'ap' : 'ar', date: e.date, ts: e.ts, due: e.due || null, entryId: e.id, total: credit, pieces, outstanding: credit });
  };

  for (const e of entries) {
    switch (e.kind) {
      case 'expense':
        money(e, -1);
        break;
      case 'sale':
        money(e, 1);
        break;
      case 'payment':
        for (const a of e.allocs) {
          const C = cycles.get(a.cycleId);
          if (!C) continue;
          touch(C, e);
          const P = personOf(C, e.personId);
          if (e.dir === 'in') {
            P.paidIn += a.amount;
            C.cash.partnersIn += a.amount;
          } else {
            P.paidOut += a.amount;
            C.cash.partnersOut += a.amount;
          }
        }
        break;
      case 'transfer': {
        const C = cycles.get(e.cycleId);
        if (!C) break;
        touch(C, e);
        personOf(C, e.fromId).transOut += e.amount;
        personOf(C, e.toId).transIn += e.amount;
        break;
      }
      case 'shares': {
        const C = cycles.get(e.cycleId);
        if (C) touch(C, e);
        break;
      }
      case 'flock': {
        const C = cycles.get(e.cycleId);
        if (!C) break;
        touch(C, e);
        C.birdEvents.push({ date: e.date, delta: e.count * QTY, kind: 'flock' });
        break;
      }
      case 'log': {
        const C = cycles.get(e.cycleId);
        if (!C) break;
        touch(C, e);
        C.logs.push(e);
        const R = monthOf(C, e.month || ymOf(e.date));
        R.count++;
        R.deaths += e.deaths || 0;
        R.culls += e.culls || 0;
        const span = e.days || 1;
        if (e.trays) {
          R.producedTrays += e.trays;
          R.producedDays += span;
          for (const [g, q] of Object.entries(e.grades || {})) if (q) R.producedByGrade[g] = (R.producedByGrade[g] || 0) + q;
        }
        if (e.feed) {
          R.feedLogged += e.feed;
          R.feedLoggedDays += span;
          (R.feedByType[e.feedType || ''] ||= blankFeed()).used += e.feed;
        }
        if (e.weight) R.weightSamples.push({ date: e.date, grams: e.weight });
        if (e.deaths) C.birdEvents.push({ date: e.date, delta: -e.deaths * QTY, kind: 'deaths' });
        if (e.culls) C.birdEvents.push({ date: e.date, delta: -e.culls * QTY, kind: 'culls' });
        break;
      }
      case 'count': {
        const C = e.cycleId ? cycles.get(e.cycleId) : null;
        if (e.item === 'cash') general.cashCounts.push(e);
        else if (C) {
          touch(C, e);
          C.counts[e.item]?.push(e);
        }
        break;
      }
      case 'party.pay':
        party(parties, e.partyId).pays.push(e);
        break;
      default:
        break;
    }
  }

  // ----- الآجل: الموردين والتجار. السداد/التحصيل يغطي أقدم فاتورة أولاً، فيُنسب للدورة صاحبة الفاتورة. -----
  for (const inv of invoices) party(parties, inv.partyId).invoices.push(inv);
  for (const P of parties.values()) {
    for (const dir of ['ap', 'ar']) {
      const queue = P.invoices.filter((i) => i.dir === dir).sort(byDate);
      const pays = P.pays.filter((p) => (dir === 'ap' ? p.dir === 'out' : p.dir === 'in')).sort(byDate);
      let qi = 0;
      for (const pay of pays) {
        let left = pay.amount;
        pay.applied = pay.applied || [];
        while (left > 0 && qi < queue.length) {
          const inv = queue[qi];
          for (const pc of inv.pieces) {
            if (!left) break;
            const take = Math.min(left, pc.left);
            if (!take) continue;
            pc.left -= take;
            inv.outstanding -= take;
            left -= take;
            const C = cycles.get(pc.cycleId);
            if (C) C.cash[dir === 'ap' ? 'partyPaid' : 'partyCollected'] += take;
            pay.applied.push({ entryId: inv.entryId, cycleId: pc.cycleId, amount: take });
          }
          if (inv.outstanding <= 0) qi++;
        }
        if (left > 0) {
          if (dir === 'ap') {
            P.advanceAp += left;
            general.cash -= left;
          } else {
            P.advanceAr += left;
            general.cash += left;
          }
        }
        if (dir === 'ap') P.paid += pay.amount;
        else P.collected += pay.amount;
      }
      for (const inv of queue) {
        if (dir === 'ap') P.apTotal += inv.total;
        else P.arTotal += inv.total;
        for (const pc of inv.pieces) {
          const C = cycles.get(pc.cycleId);
          if (C && pc.left) C[dir] += pc.left;
        }
        P[dir] += inv.outstanding;
      }
    }
    // موجب = لينا عنده (تاجر عليه فلوس أو مورد دفعنا له مقدماً)، سالب = علينا له.
    P.net = P.ar + P.advanceAp - P.ap - P.advanceAr;
  }

  for (const C of cycles.values()) finishCycle(C, state, today);

  return { cycles, parties, invoices, general, today, entries };
}

function addFeedTypes(into, from) {
  for (const [t, v] of Object.entries(from)) {
    const x = (into[t] ||= blankFeed());
    for (const k of Object.keys(x)) x[k] += v[k] || 0;
  }
  return into;
}

// عدد الأيام المشتركة بين فترتين (شاملة الطرفين).
function overlapDays(a1, a2, b1, b2) {
  const lo = a1 > b1 ? a1 : b1;
  const hi = a2 < b2 ? a2 : b2;
  return hi < lo ? 0 : daysBetween(lo, hi) + 1;
}

function finishCycle(C, state, today) {
  const cycle = C.cycle;
  C.entries.sort(byDate);
  C.birdEvents.sort(byDate);
  C.logs.sort(byDate);
  C.counts.birds.sort(byDate);
  C.counts.feed.sort(byDate);
  const closed = state.closed.get(scopeOf(C.id)) || new Map();

  // عدد الطيور في تاريخ: آخر جرد قبله (أو العدد عند البداية) ± الإضافات − النافق − المباع بعده.
  C.birdsAt = (date) => {
    if (!cycle.startDate || date < cycle.startDate) return 0;
    let base = null;
    for (const c of C.counts.birds) if (c.date <= date) base = c;
    let n = base ? base.qty : 0;
    for (const ev of C.birdEvents) {
      if (ev.date > date) break;
      if (base && ev.date <= base.date) continue;
      n += ev.delta;
    }
    return Math.max(0, Math.round(n / QTY));
  };

  // الشهور من البداية حتى آخر قيد (والشهر الحالي للدورة الشغالة).
  const keys = [...C.months.keys()].sort();
  let first = cycle.startDate ? ymOf(cycle.startDate) : keys[0] || ymOf(today);
  if (keys[0] && keys[0] < first) first = keys[0];
  let last = keys[keys.length - 1] || first;
  const endDate = cycle.endDate || today;
  if ((cycle.status || 'active') === 'active' && ymOf(today) > last) last = ymOf(today);
  C.monthList = monthsRange(first, last).map((m) => monthOf(C, m));

  const totals = { sales: 0, expenses: 0, opRevenue: 0, opExpenses: 0, opNet: 0, capExpenses: 0, capRevenue: 0, capNet: 0, net: 0, deaths: 0, culls: 0, producedTrays: 0, eggs: 0, eggsAmount: 0, birdsSold: 0, weightSold: 0, birdsAmount: 0, birdsWeightAmount: 0, feedQty: 0, feedAmount: 0, feedByType: {}, producedByGrade: {} };
  for (const r of C.monthList) {
    r.phase = C.phaseOf(r.month);
    r.pre = r.phase !== 'regular';
    r.lay = r.phase === 'lay';
    r.closed = closed.has(r.month);
    r.closedInfo = closed.get(r.month) || null;
    r.opRevenue = r.pre ? 0 : r.sales - r.capSales;
    r.capRevenue = r.pre ? r.sales : r.capSales;
    r.opNet = r.opRevenue - r.opExpenses;
    r.capNet = r.capRevenue - r.capExpenses;
    const from = `${r.month}-01`;
    const to = lastDayOf(r.month);
    r.days = cycle.startDate ? overlapDays(from, to, cycle.startDate, endDate) : daysInMonth(r.month);
    r.birdsStart = C.birdsAt(addDays(from, -1)) || C.birdsAt(cycle.startDate && cycle.startDate > from ? cycle.startDate : from);
    r.birdsEnd = C.birdsAt(to < endDate ? to : endDate);
    for (const k of ['sales', 'expenses', 'opRevenue', 'opExpenses', 'opNet', 'capExpenses', 'capRevenue', 'capNet', 'deaths', 'culls', 'producedTrays']) totals[k] += r[k];
    totals.eggs += r.eggs.qty;
    totals.eggsAmount += r.eggs.amount;
    totals.birdsSold += r.birds.qty;
    totals.weightSold += r.birds.weight;
    totals.birdsAmount += r.birds.amount;
    totals.birdsWeightAmount += r.birds.weightAmount;
    addFeedTypes(totals.feedByType, r.feedByType);
    for (const [g, q] of Object.entries(r.producedByGrade)) totals.producedByGrade[g] = (totals.producedByGrade[g] || 0) + q;
    const f = r.byCategory.feed;
    if (f) {
      totals.feedQty += f.qty;
      totals.feedAmount += f.amount;
    }
  }
  totals.net = totals.opNet + totals.capNet;
  const sumPhase = (ph) => {
    const rows = C.monthList.filter((r) => r.phase === ph && r.count);
    return { from: rows[0]?.month || null, to: rows[rows.length - 1]?.month || null, months: rows.length, revenue: rows.reduce((a, r) => a + r.sales, 0), expenses: rows.reduce((a, r) => a + r.expenses, 0), net: rows.reduce((a, r) => a + r.opNet + r.capNet, 0) };
  };
  totals.rearing = sumPhase('rearing');
  totals.lay = sumPhase('lay');
  totals.regular = sumPhase('regular');
  totals.establishment = -(totals.rearing.net + totals.lay.net);
  C.totals = totals;

  // الحصص الحالية والأرصدة.
  C.currentShares = sharesAt(C.shares, today) || null;
  const cur = new Map((C.currentShares?.stakes || []).map((s) => [s.personId, s]));
  for (const P of C.people.values()) {
    P.position = P.paidIn - P.paidOut + P.transIn - P.transOut + P.results;
    P.share = cur.get(P.personId) || null;
  }
  for (const s of cur.values()) personOf(C, s.personId).share = s;
  const c = C.cash;
  c.total = c.partnersIn - c.partnersOut + c.salesCollected - c.expensesPaid + c.partyCollected - c.partyPaid;
  C.netAssets = c.total + C.ar - C.ap;
  C.positionsTotal = [...C.people.values()].reduce((a, p) => a + p.position, 0);

  C.feed = feedInfo(C, state, today);
  C.days = cycle.startDate ? Math.max(0, daysBetween(cycle.startDate, endDate)) : 0;
  C.ageDays = (cycle.ageDays || 0) + C.days;
  C.birdsNow = C.birdsAt(endDate < today ? endDate : today);
  C.kpis = cycleKpis(C, state);
}

// ----- العلف: المعدل اليومي والمخزون التقديري وكام يوم يكفي -----
// المعدل: من الاستهلاك المسجل يومياً (آخر 14 يوم) لو موجود، وإلا من الجرد (بين آخر جردين)، وإلا تقريبي من الشراء (آخر 30 يوم).
// المخزون: آخر جرد + المشترى بعده − المستهلك بعده (المسجل، أو المعدل × الأيام).
export function feedInfo(C, state, today) {
  const unit = entity(state, 'category', 'feed')?.unit || '';
  const buys = C.feedBuys.slice().sort(byDate);
  const boughtBetween = (a, b) => buys.reduce((s, e) => s + (e.date > a && e.date <= b ? e.qty : 0), 0);
  const counts = C.counts.feed;
  const intervals = [];
  for (let i = 1; i < counts.length; i++) {
    const a = counts[i - 1];
    const b = counts[i];
    const days = daysBetween(a.date, b.date);
    if (days <= 0) continue;
    const used = a.qty + boughtBetween(a.date, b.date) - b.qty;
    intervals.push({ from: a.date, to: b.date, days, used, perDay: used / days });
  }
  const logged = C.logs.filter((l) => l.feed > 0);
  const since = addDays(today, -14);
  const recent = logged.filter((l) => l.date > since && l.date <= today);
  let rate = null;
  let source = null;
  const recentDays = recent.reduce((s, l) => s + (l.days || 1), 0);
  if (recent.length && recentDays >= 3) {
    rate = recent.reduce((s, l) => s + l.feed, 0) / recentDays;
    source = 'log';
  } else if (intervals.length) {
    rate = intervals[intervals.length - 1].perDay;
    source = 'count';
  } else {
    const from = addDays(today, -30);
    const qty = boughtBetween(from, today);
    if (qty > 0 && (C.cycle.status || 'active') === 'active') {
      const startD = C.cycle.startDate > from ? C.cycle.startDate : from;
      rate = qty / Math.max(1, daysBetween(startD, today));
      source = 'buy';
    }
  }
  const lastCount = counts.filter((c) => c.date <= today).pop() || null;
  let stock = null;
  if (lastCount) {
    const bought = boughtBetween(lastCount.date, today);
    const usedLogged = logged.filter((l) => l.date > lastCount.date && l.date <= today).reduce((s, l) => s + l.feed, 0);
    const days = daysBetween(lastCount.date, today);
    const used = usedLogged || (rate ? rate * days : 0);
    stock = { date: lastCount.date, counted: lastCount.qty, bought, used, estimate: Math.max(0, lastCount.qty + bought - used), approx: !usedLogged && days > 0 };
  }
  return { unit, kg: kgPerUnit(unit), rate, source, stock, daysLeft: stock && rate > 0 ? stock.estimate / rate : null, intervals, buys };
}

// ----- المؤشرات -----
const avgBirds = (r) => (r.birdsStart || r.birdsEnd ? (r.birdsStart + r.birdsEnd) / 2 : 0);

export function monthKpis(r, { kg = 1000 } = {}) {
  const trays = r.eggs.qty;
  const feed = r.byCategory.feed || blankCat();
  const days = r.days || (r.month ? daysInMonth(r.month) : 0);
  const birds = avgBirds(r);
  const feedPerDay = r.feedLoggedDays > 0 ? r.feedLogged / r.feedLoggedDays / QTY : feed.qty && days ? feed.qty / QTY / days : null;
  // الإنتاج اليومي: من التسجيل (على أيامه) لو موجود، وإلا من المباع على أيام الشهر.
  const fromLog = r.producedDays > 0;
  const producedPerDay = fromLog ? r.producedTrays / QTY / r.producedDays : trays && days ? trays / QTY / days : null;
  const exp = r.pre ? r.expenses : r.opExpenses;
  return {
    trays,
    eggAvg: trays ? mulDiv(r.eggs.amount, QTY, trays) : null,
    costPerTray: trays ? mulDiv(exp, QTY, trays) : null,
    feedQty: feed.qty,
    feedAvg: feed.qty ? mulDiv(feed.qtyAmount, QTY, feed.qty) : null,
    feedPerDay,
    feedFromLog: r.feedLoggedDays > 0,
    feedKgPerDay: feedPerDay !== null && kg ? feedPerDay * kg : null,
    feedGramsPerBird: feedPerDay !== null && kg && birds ? (feedPerDay * kg * 1000) / birds : null,
    birds,
    days,
    producedPerDay,
    producedFromLog: fromLog,
    layRate: producedPerDay && birds ? (producedPerDay * EGGS_PER_TRAY) / birds : null,
    deaths: r.deaths,
    mortality: r.birdsStart ? r.deaths / r.birdsStart : null,
    culls: r.culls,
    cullRate: r.birdsStart ? r.culls / r.birdsStart : null,
    net: r.opNet + r.capNet,
    margin: r.opRevenue ? r.opNet / r.opRevenue : null,
  };
}

function cycleKpis(C, state) {
  const t = C.totals;
  const kg = C.feed.kg ?? 1000;
  const settled = C.monthList.filter((r) => r.phase === 'regular' && r.count);
  let breakEven = null;
  for (const r of C.monthList.filter((x) => !x.pre && x.count))
    if (r.opRevenue > 0 && r.opNet >= 0) {
      breakEven = r.month;
      break;
    }
  const capital = t.capExpenses - t.capRevenue;
  const avg = settled.length ? settled.reduce((a, r) => a + r.opNet + r.capNet, 0) / settled.length : null;
  const placed = (C.cycle.birds || 0) + C.birdEvents.filter((e) => e.kind === 'flock' && e.delta > 0).reduce((a, e) => a + e.delta / QTY, 0);
  const weightKg = t.weightSold / QTY;
  const feedKg = kg ? (t.feedQty / QTY) * kg : null;
  const lastWeight = C.logs.filter((l) => l.weight).pop() || null;
  return {
    capital,
    roi: capital > 0 ? t.net / capital : null,
    avgMonthlyNet: settled.length ? Math.round(avg) : null,
    monthsToRecover: t.net < 0 && avg > 0 ? -t.net / avg : null,
    breakEven,
    settledMonths: settled.length,
    placed,
    mortality: placed ? t.deaths / placed : null,
    cullRate: placed ? t.culls / placed : null,
    // التسمين: معامل التحويل = كيلو علف ÷ كيلو لحم مباع، وتكلفة كيلو اللحم.
    weightKg,
    avgWeight: t.birdsSold && weightKg ? weightKg / (t.birdsSold / QTY) : null,
    fcr: feedKg && weightKg ? feedKg / weightKg : null,
    costPerKg: weightKg ? mulDiv(t.expenses, QTY, t.weightSold) : null,
    pricePerKg: weightKg ? mulDiv(t.birdsWeightAmount, QTY, t.weightSold) : null,
    lastWeight: lastWeight ? { date: lastWeight.date, grams: lastWeight.weight } : null,
  };
}

// تجميع شهور متتالية في فترة بنفس شكل الشهر (لفترة البشاير والتأسيس أو أي فترة).
export function aggregateMonths(rows) {
  const out = blankMonth(rows[0]?.month || '');
  out.from = rows[0]?.month || null;
  out.to = rows[rows.length - 1]?.month || null;
  out.months = rows.map((r) => r.month);
  out.phase = rows[0]?.phase || 'regular';
  out.pre = rows.every((r) => r.pre);
  out.lay = rows.every((r) => r.lay);
  out.closed = rows.length > 0 && rows.every((r) => r.closed);
  out.anyClosed = rows.some((r) => r.closed);
  for (const r of rows) {
    for (const k of ['count', 'sales', 'capSales', 'expenses', 'capExpenses', 'opExpenses', 'opRevenue', 'capRevenue', 'opNet', 'capNet', 'deaths', 'culls', 'producedTrays', 'producedDays', 'feedLogged', 'feedLoggedDays', 'days', 'unallocated']) out[k] += r[k];
    for (const [g, q] of Object.entries(r.producedByGrade)) out.producedByGrade[g] = (out.producedByGrade[g] || 0) + q;
    addFeedTypes(out.feedByType, r.feedByType);
    out.eggs.qty += r.eggs.qty;
    out.eggs.amount += r.eggs.amount;
    for (const [g, v] of Object.entries(r.eggs.byGrade)) {
      const t = (out.eggs.byGrade[g] ||= { qty: 0, amount: 0 });
      t.qty += v.qty;
      t.amount += v.amount;
    }
    for (const p of ['birds', 'manure', 'bags', 'other']) for (const [k, v] of Object.entries(r[p])) out[p][k] = (out[p][k] || 0) + v;
    for (const [c, v] of Object.entries(r.byCategory)) {
      const t = (out.byCategory[c] ||= blankCat());
      for (const k of Object.keys(t)) t[k] += v[k] || 0;
    }
    for (const [pid, v] of Object.entries(r.byPerson)) out.byPerson[pid] = (out.byPerson[pid] || 0) + v;
    out.weightSamples.push(...r.weightSamples);
  }
  out.birdsStart = rows[0]?.birdsStart || 0;
  out.birdsEnd = rows[rows.length - 1]?.birdsEnd || 0;
  return out;
}

// ----- كشف حساب شريك في دورة: دفعاته واستلامه ونقل الرصيد + نصيبه من نتيجة كل شهر، برصيد تراكمي. -----
export function cycleStatement(C, personId) {
  const lines = [];
  for (const e of C.entries) {
    if (e.kind === 'payment' && e.personId === personId) {
      const a = e.allocs.filter((x) => x.cycleId === C.id).reduce((s, x) => s + x.amount, 0);
      if (a) lines.push({ date: e.date, kind: e.dir === 'in' ? 'paid' : 'received', amount: e.dir === 'in' ? a : -a, entry: e, cycleId: C.id });
    } else if (e.kind === 'transfer' && (e.fromId === personId || e.toId === personId)) {
      lines.push({ date: e.date, kind: 'transfer', amount: e.toId === personId ? e.amount : -e.amount, entry: e, cycleId: C.id });
    }
  }
  for (const r of C.monthList) {
    const v = r.byPerson[personId];
    if (v) lines.push({ date: lastDayOf(r.month), month: r.month, kind: r.lay ? 'lay' : r.pre ? 'capital' : 'month', amount: v, cycleId: C.id });
  }
  lines.sort((a, b) => cmp(a.date, b.date) || (a.month ? 1 : 0) - (b.month ? 1 : 0));
  let bal = 0;
  for (const l of lines) l.balance = bal += l.amount;
  return lines;
}

// ----- شريك عبر كل الدورات: الرصيد في كل دورة والإجمالي، وكشف مجمّع. -----
export function personSummary(data, personId) {
  const rows = [];
  for (const C of data.cycles.values()) {
    const P = C.people.get(personId);
    if (!P) continue;
    if (!P.everStake && !P.paidIn && !P.paidOut && !P.results && !P.transIn && !P.transOut) continue;
    rows.push({ cycleId: C.id, cycle: C.cycle, position: P.position, share: P.share, paidIn: P.paidIn, paidOut: P.paidOut, results: P.results, trans: P.transIn - P.transOut });
  }
  const total = rows.reduce((a, r) => a + r.position, 0);
  return { rows, total };
}

export function personStatement(data, personId) {
  const lines = [];
  for (const C of data.cycles.values()) if (C.people.has(personId)) for (const l of cycleStatement(C, personId)) lines.push({ ...l, cycleBalance: l.balance });
  lines.sort((a, b) => cmp(a.date, b.date) || (a.month ? 1 : 0) - (b.month ? 1 : 0));
  let bal = 0;
  for (const l of lines) l.balance = bal += l.amount;
  return lines;
}

// ----- أسعار الشراء والبيع -----
function monthsBefore(date, n) {
  const ym = addMonths(ymOf(date), -n);
  const day = Math.min(Number(date.slice(8, 10)), daysInMonth(ym));
  return `${ym}-${String(day).padStart(2, '0')}`;
}

// سعر وحدة بند (العلف أساساً): المتوسط المرجّح لمشتريات آخر «months» شهور حتى التاريخ (كل الدورات)، وآخر سعر.
// feedType: لنوع علف بعينه.
export function unitPriceStats(state, category, date, { months = PRICE_CHECK.months, excludeId = null, feedType = null } = {}) {
  const from = monthsBefore(date, months);
  let qty = 0;
  let amount = 0;
  let count = 0;
  let last = null;
  for (const e of activeEntries(state, (x) => x.kind === 'expense' && x.category === category && x.qty > 0 && x.id !== excludeId && x.date <= date && (!feedType || x.feedType === feedType))) {
    if (e.date >= from) {
      qty += e.qty;
      amount += e.amount;
      count++;
    }
    if (!last || cmp(e.date, last.date) > 0 || (e.date === last.date && cmp(e.ts, last.ts) > 0)) last = e;
  }
  return { from, months, count, qty, avg: qty ? mulDiv(amount, QTY, qty) : null, last: last ? { date: last.date, price: mulDiv(last.amount, QTY, last.qty) } : null };
}

export function priceCheck(price, ref, warnPct = PRICE_CHECK.warnPct) {
  if (!price || !ref) return null;
  const diff = (price - ref) / ref;
  return { diff, warn: Math.abs(diff) * 100 > warnPct };
}

// متوسط سعر بيع منتج (البيض: الطبق، الطيور: الكيلو) في فترة [from, to] من كل الدورات.
export function salePriceAvg(state, product, from, to, { grade = null } = {}) {
  let qty = 0;
  let amount = 0;
  for (const e of activeEntries(state, (x) => x.kind === 'sale' && x.product === product && x.date > from && x.date <= to && (!grade || x.grade === grade))) {
    const q = product === 'birds' ? e.weight : e.qty;
    if (!q) continue;
    qty += q;
    amount += e.amount;
  }
  return qty ? { avg: mulDiv(amount, QTY, qty), qty } : null;
}

// النقدية مع المدير المحسوبة حتى تاريخ (كل الدورات): للمقارنة بجرد النقدية.
export function cashAt(state, date) {
  let n = 0;
  for (const e of activeEntries(state, (x) => x.date <= date)) {
    if (e.kind === 'payment') n += e.dir === 'in' ? e.amount : -e.amount;
    else if (e.kind === 'expense') n -= e.partyId ? e.paid : e.amount;
    else if (e.kind === 'sale') n += e.partyId ? e.paid : e.amount;
    else if (e.kind === 'party.pay') n += e.dir === 'in' ? e.amount : -e.amount;
  }
  return n;
}

export const DUE_SOON = DECISION_RULES.dueSoonDays;
