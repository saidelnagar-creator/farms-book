// الشاشة المجمّعة للمدير: السيولة (معاه وليه وعليه)، العلف والفلوس الجاية، مقارنة الدورات، وتنبيهات القرار.
// كل الأرقام مشتقة من farmData — لا يُخزَّن أي رصيد.
import { entity } from '../../engine.js';
import { QTY, lineAmount, mulDiv } from '../../money.js';
import { addDays, addMonths, cmp, todayISO, ymOf } from '../../util.js';
import { ME } from '../common.js';
import { DECISION_RULES, PRICE_CHECK } from './config.js';
import { cashAt, farmData, monthKpis, priceCheck, salePriceAvg, unitPriceStats } from './calc.js';

export const isActive = (C) => (C.cycle.status || 'active') === 'active' && !C.cycle.archived;

// صافي ما على/لِـ المدير مع كل الأطراف.
export function moneyTotals(data) {
  let cash = data.general.cash;
  let partnersOwed = 0; // للشركاء عندنا (أرصدتهم الموجبة)
  let partnersOwe = 0; // على الشركاء لنا (أرصدتهم السالبة)
  let mine = 0;
  let unallocated = 0;
  let ap = 0;
  let ar = 0;
  for (const C of data.cycles.values()) {
    cash += C.cash.total;
    unallocated += C.unallocated;
    for (const P of C.people.values()) {
      if (P.personId === ME) mine += P.position;
      else if (P.position > 0) partnersOwed += P.position;
      else partnersOwe -= P.position;
    }
  }
  let payables = 0;
  let receivables = 0;
  for (const P of data.parties.values()) {
    ap += P.ap;
    ar += P.ar;
    if (P.net > 0) receivables += P.net;
    else payables -= P.net;
  }
  return { cash, receivables, payables, ap, ar, partnersOwed, partnersOwe, mine, unallocated, net: cash + receivables - payables - partnersOwed + partnersOwe };
}

// سطر مقارنة لكل دورة شغالة: الشهر الحالي والشهر اللي قبله ومؤشراتهما.
function cycleRow(state, C, today) {
  const kg = C.feed.kg ?? 1000;
  const now = ymOf(today);
  const prev = addMonths(now, -1);
  const cur = C.months.get(now) || null;
  const last = C.months.get(prev) || null;
  const before = C.months.get(addMonths(now, -2)) || null;
  const kCur = cur ? monthKpis(cur, { kg }) : null;
  const kLast = last ? monthKpis(last, { kg }) : null;
  const kBefore = before ? monthKpis(before, { kg }) : null;
  return {
    C,
    id: C.id,
    cycle: C.cycle,
    farm: entity(state, 'farm', C.cycle.farmId),
    birds: C.birdsNow,
    ageDays: C.ageDays,
    cur,
    last,
    kCur,
    kLast,
    kBefore,
    cash: C.cash.total,
    netAssets: C.netAssets,
    feedDays: C.feed.daysLeft,
    totalNet: C.totals.net,
  };
}

export function dashboard(state, today = todayISO()) {
  const data = farmData(state, today);
  const totals = moneyTotals(data);
  const active = [...data.cycles.values()].filter(isActive);
  const rows = active.map((C) => cycleRow(state, C, today)).sort((a, b) => cmp(a.farm?.name || '', b.farm?.name || '') || cmp(a.cycle.name, b.cycle.name));

  // ----- العلف: المطلوب للأيام الجاية بآخر سعر -----
  const H = DECISION_RULES.feedHorizonDays;
  const fp = unitPriceStats(state, 'feed', today);
  const feedPrice = fp.last?.price ?? fp.avg ?? null;
  const feed = { horizon: H, price: feedPrice, unit: entity(state, 'category', 'feed')?.unit || '', rows: [], qty: 0, amount: 0, unknown: 0 };
  for (const r of rows) {
    const f = r.C.feed;
    if (!f.rate) {
      feed.unknown++;
      continue;
    }
    const need = Math.round(f.rate * H);
    const stock = f.stock ? Math.round(f.stock.estimate) : 0;
    const toBuy = Math.max(0, need - stock);
    feed.rows.push({ id: r.id, name: r.cycle.name, rate: f.rate, source: f.source, stock: f.stock ? stock : null, daysLeft: f.daysLeft, need, toBuy });
    feed.qty += toBuy;
  }
  feed.amount = feedPrice ? lineAmount(feed.qty, feedPrice) : null;

  // ----- الآجل المستحق -----
  const soon = addDays(today, DECISION_RULES.dueSoonDays);
  const dues = data.invoices.filter((i) => i.outstanding > 0 && i.due && i.due <= soon).sort((a, b) => cmp(a.due, b.due));

  // ----- تنبيهات القرار -----
  const alerts = [];
  const add = (level, title, href, hint = '') => alerts.push({ level, title, href, hint });
  for (const r of rows) {
    const n = r.cycle.name;
    const href = `#/cycle/${r.id}`;
    if (r.feedDays !== null && r.feedDays < DECISION_RULES.feedDaysWarn) add('bad', `${n}: العلف يكفي حوالي ${Math.max(0, Math.floor(r.feedDays))} يوم`, `${href}/feed`, 'حسب آخر جرد والمعدل اليومي');
    const layer = (r.cycle.kind || 'layer') === 'layer';
    if (layer && r.last && !r.last.pre && r.last.count && r.last.opNet < 0) add('bad', `${n}: خسارة شهر ${r.last.month}`, `${href}/months`, 'المبيعات أقل من مصروفات التشغيل — راجع السعر والإنتاج، أو فكّر في بيع القطيع');
    if (layer && r.kCur?.trays && r.kCur.costPerTray && r.kCur.eggAvg && r.kCur.costPerTray > r.kCur.eggAvg && r.cur && !r.cur.pre) add('warn', `${n}: تكلفة الطبق هذا الشهر أعلى من سعر البيع`, href);
    const lr = r.kLast?.layRate;
    const lb = r.kBefore?.layRate;
    if (layer && r.last && !r.last.pre && lr !== null && lr !== undefined) {
      if (lb && (lb - lr) * 100 >= DECISION_RULES.layRateDropPts) add('warn', `${n}: نسبة الإنتاج نزلت من ${(lb * 100).toFixed(0)}% إلى ${(lr * 100).toFixed(0)}%`, `${href}/kpis`);
      else if (lr < DECISION_RULES.layRateLow) add('warn', `${n}: نسبة الإنتاج ${(lr * 100).toFixed(0)}% فقط`, `${href}/kpis`);
    }
    const mort = r.kCur?.mortality ?? null;
    if (mort !== null && mort >= DECISION_RULES.mortalityWarn) add('warn', `${n}: نافق الشهر ${(mort * 100).toFixed(1)}% من القطيع`, `${href}/kpis`);
    if (r.cash < 0) add('info', `${n}: صرفت أكتر من فلوسها بـ ${(Math.abs(r.cash) / 100).toLocaleString('en-US')} (متسلّفة من فلوس الباقيين)`, `${href}/partners`);
  }
  for (const d of dues) {
    const who = entity(state, 'person', d.partyId)?.name || '؟';
    const late = d.due < today;
    add(late ? 'bad' : 'warn', `${d.dir === 'ap' ? `سداد لـ ${who}` : `تحصيل من ${who}`}: ${(d.outstanding / 100).toLocaleString('en-US')}${late ? ' (متأخر)' : ''}`, `#/party/${d.partyId}`, `الاستحقاق ${d.due}`);
  }

  // ----- الأسعار -----
  const W = DECISION_RULES.priceWindowDays;
  const prices = {};
  const egg = salePriceAvg(state, 'eggs', addDays(today, -W), today, { grade: 'normal' });
  const eggBefore = salePriceAvg(state, 'eggs', addDays(today, -2 * W), addDays(today, -W), { grade: 'normal' });
  prices.egg = { now: egg?.avg ?? null, before: eggBefore?.avg ?? null };
  if (egg && eggBefore) {
    const ch = priceCheck(egg.avg, eggBefore.avg, DECISION_RULES.priceMovePct);
    prices.egg.diff = ch.diff;
    if (ch.warn) add(ch.diff > 0 ? 'info' : 'warn', `سعر طبق البيض ${ch.diff > 0 ? 'طلع' : 'نزل'} ${(Math.abs(ch.diff) * 100).toFixed(0)}% عن الأسبوعين اللي قبلهم`, '#/prices');
  }
  const meat = salePriceAvg(state, 'birds', addDays(today, -30), today);
  prices.meat = meat?.avg ?? null;
  prices.feed = { last: fp.last, avg: fp.avg };
  if (fp.last && fp.avg) {
    const ch = priceCheck(fp.last.price, fp.avg, PRICE_CHECK.warnPct);
    prices.feed.diff = ch.diff;
    if (ch.warn) add(ch.diff > 0 ? 'warn' : 'info', `آخر سعر علف ${ch.diff > 0 ? 'أعلى' : 'أقل'} ${(Math.abs(ch.diff) * 100).toFixed(0)}% من متوسط ${PRICE_CHECK.months} شهور`, '#/prices');
  }
  const rank = { bad: 0, warn: 1, info: 2 };
  alerts.sort((a, b) => rank[a.level] - rank[b.level]);

  // ----- تجميع بالمزرعة -----
  const farms = new Map();
  for (const r of rows) {
    const k = r.farm?.id || '';
    const f = farms.get(k) || { farm: r.farm, cycles: 0, birds: 0, cash: 0, curNet: 0, lastNet: 0 };
    f.cycles++;
    f.birds += r.birds;
    f.cash += r.cash;
    f.curNet += r.kCur?.net || 0;
    f.lastNet += r.kLast?.net || 0;
    farms.set(k, f);
  }

  // آخر جرد نقدية: المعدود مقابل المحسوب من الحركات لحد تاريخه.
  const lastCash = data.general.cashCounts.slice().sort((a, b) => cmp(a.date, b.date) || cmp(a.ts, b.ts)).pop() || null;
  const cashCheck = lastCash ? { date: lastCash.date, reported: lastCash.amount, expected: cashAt(state, lastCash.date), diff: lastCash.amount - cashAt(state, lastCash.date) } : null;
  if (cashCheck && cashCheck.diff) add('warn', `جرد النقدية ${cashCheck.date}: ${cashCheck.diff > 0 ? 'زيادة' : 'عجز'} ${(Math.abs(cashCheck.diff) / 100).toLocaleString('en-US')} عن المحسوب`, '#/entries', 'راجع حركات ناقصة أو مكررة');
  alerts.sort((a, b) => rank[a.level] - rank[b.level]);

  return { data, totals, rows, feed, dues, alerts, prices, farms: [...farms.values()], cashCheck };
}

// تقرير الأسعار: متوسط سعر الطبق والعلف ولحم الطيور شهراً بشهر (كل الدورات).
export function priceHistory(state, months = 6, today = todayISO()) {
  const out = [];
  for (let i = months - 1; i >= 0; i--) {
    const m = addMonths(ymOf(today), -i);
    const from = addDays(`${m}-01`, -1);
    const to = i === 0 ? today : addDays(`${addMonths(m, 1)}-01`, -1);
    const egg = salePriceAvg(state, 'eggs', from, to, { grade: 'normal' });
    const meat = salePriceAvg(state, 'birds', from, to);
    let fq = 0;
    let fa = 0;
    const types = {}; // نوع العلف → { qty, amount }
    for (const e of state.entries) if (!e.voided && e.kind === 'expense' && e.category === 'feed' && e.qty && e.date > from && e.date <= to) {
      fq += e.qty;
      fa += e.amount;
      if (e.feedType) {
        const t = (types[e.feedType] ||= { qty: 0, amount: 0 });
        t.qty += e.qty;
        t.amount += e.amount;
      }
    }
    const feedByType = Object.fromEntries(Object.entries(types).map(([k, v]) => [k, mulDiv(v.amount, QTY, v.qty)]));
    out.push({ month: m, egg: egg?.avg ?? null, eggTrays: egg?.qty ?? 0, meat: meat?.avg ?? null, feed: fq ? mulDiv(fa, QTY, fq) : null, feedQty: fq, feedByType });
  }
  return out;
}
