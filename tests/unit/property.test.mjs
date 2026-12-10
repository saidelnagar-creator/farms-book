// خواص عشوائية: دفاتر عشوائية بكل أنواع القيود، والثوابت المحاسبية لازم تتحقق دائماً.
//  1) لكل دورة: النقدية + ليها − عليها = مجموع أرصدة الشركاء (+ غير الموزَّع).
//  2) نقدية كل الدورات + العام = النقدية المحسوبة مباشرة من الحركات.
//  3) نتيجة كل دورة = مجموع أنصبة الشركاء الشهرية (+ غير الموزَّع).
//  4) لا فاتورة آجلة بمتبقي سالب، ومجموع المتبقي = رصيد المورد/التاجر.
//  5) إعادة البناء من السجل تعطي نفس النتائج.
//  6) العلف بالأنواع مجموعه = بند العلف، والإنتاج بالأنواع ≤ الإنتاج، والبحث يطابق إجماليات الدورة.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Book } from '../../app/src/core/book.js';
import { farmData, cashAt } from '../../app/src/core/modules/farms/calc.js';
import { moneyTotals } from '../../app/src/core/modules/farms/dashboard.js';
import { allocsByBirds, exitPartnerEntries, joinPartnerEntries, sellStakeEntries } from '../../app/src/core/modules/farms/flows.js';
import { searchEntries, signOf } from '../../app/src/core/modules/farms/reports.js';
import { describeEntry } from '../../app/src/core/engine.js';
import { addDays } from '../../app/src/core/util.js';

function rng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const TODAY = '2026-12-31';

function randomBook(seed) {
  const r = rng(seed);
  const int = (a, b) => a + Math.floor(r() * (b - a + 1));
  const pick = (arr) => arr[Math.floor(r() * arr.length)];
  const o = { now: '2026-12-31T10:00:00.000Z' };
  const b = Book.seeded();
  const people = ['me'];
  for (let i = 0; i < 5; i++) people.push(b.upsert('person', { id: `p${i}`, name: `شريك ${i}` }, o).id);
  const parties = ['s1', 's2', 't1'].map((id) => b.upsert('person', { id, name: `طرف ${id}` }, o).id);
  b.upsert('farm', { id: 'f', name: 'مزرعة' }, o);
  const cycles = [];
  const nC = int(2, 4);
  for (let i = 0; i < nC; i++) {
    const id = `c${i}`;
    const start = `2026-0${int(1, 3)}-0${int(1, 9)}`;
    b.upsert('cycle', { id, farmId: 'f', name: `دورة ${i}`, kind: r() < 0.7 ? 'layer' : 'broiler', startDate: start, birds: int(500, 5000), status: 'active', settleFrom: r() < 0.5 ? '2026-05' : null }, o);
    const k = int(1, 3);
    const ppl = people.slice().sort(() => r() - 0.5).slice(0, k);
    const stakes = ppl.map((p) => ({ personId: p, num: 1, den: k }));
    b.addEntry({ kind: 'shares', cycleId: id, date: start, from: start, stakes }, o);
    cycles.push({ id, start });
  }
  let date = '2026-03-15';
  for (let n = 0; n < 140; n++) {
    date = addDays(date, int(0, 2));
    if (date > TODAY) break;
    const c = pick(cycles);
    const k = r();
    try {
      if (k < 0.25) {
        const amount = int(1, 500000);
        const multi = r() < 0.3 && cycles.length > 1;
        const ids = multi ? [c.id, pick(cycles.filter((x) => x.id !== c.id)).id] : [c.id];
        const qty = r() < 0.5 ? int(1, 20000) : null;
        let allocs;
        if (multi) allocs = allocsByBirds(b.state, ids, date, amount, qty).map(({ birds, ...a }) => a);
        else allocs = [{ cycleId: c.id, amount }];
        const credit = r() < 0.4;
        const cashParty = !credit && r() < 0.3; // كاش باسم المورد
        const category = pick(['feed', 'vet', 'labor', 'chicks']);
        const feedType = category === 'feed' && r() < 0.6 ? pick(['starter', 'grower', 'layer']) : undefined;
        b.addEntry({ kind: 'expense', category, ...(feedType ? { feedType } : {}), date, amount, ...(qty ? { qty } : {}), allocs, ...(credit ? { partyId: pick(parties.slice(0, 2)), paid: int(0, amount) } : cashParty ? { partyId: pick(parties.slice(0, 2)), paid: amount } : {}), ...(r() < 0.1 ? { month: '2026-04' } : {}) }, o);
      } else if (k < 0.45) {
        const trays = int(1, 900);
        const price = int(1000, 20000);
        const amount = Math.round((trays * 1000 * price) / 1000);
        const credit = r() < 0.4;
        const cashParty = !credit && r() < 0.3;
        b.addEntry({ kind: 'sale', product: 'eggs', grade: 'normal', date, qty: trays * 1000, price, amount, allocs: [{ cycleId: c.id, amount }], ...(credit ? { partyId: 't1', paid: int(0, amount) } : cashParty ? { partyId: 't1', paid: amount } : {}) }, o);
      } else if (k < 0.55) {
        const data = farmData(b.state, TODAY);
        const C = data.cycles.get(c.id);
        const p = pick([...C.people.values()].filter((x) => x.everStake));
        const amount = int(1, 300000);
        if (p) b.addEntry({ kind: 'payment', personId: p.personId, dir: r() < 0.6 ? 'in' : 'out', date, amount, allocs: [{ cycleId: c.id, amount }] }, o);
      } else if (k < 0.62) {
        b.addEntry({ kind: 'party.pay', partyId: pick(parties), dir: r() < 0.6 ? 'out' : 'in', date, amount: int(1, 400000) }, o);
      } else if (k < 0.7) {
        const trays = int(0, 300) * 1000;
        const normal = int(0, trays / 1000) * 1000;
        const grades = trays && r() < 0.5 ? { normal, broken: trays - normal } : undefined;
        const feed = r() < 0.5 ? int(1, 2000) : undefined;
        b.addEntry({ kind: 'log', cycleId: c.id, date, deaths: int(0, 20), culls: r() < 0.3 ? int(1, 15) : undefined, trays, grades, days: int(1, 7), feed, feedType: feed && r() < 0.5 ? pick(['grower', 'layer']) : undefined }, o);
      } else if (k < 0.75 && date >= c.start) {
        b.addEntries(joinPartnerEntries(b.state, { cycleId: c.id, personId: pick(people), date, birds: int(10, 2000), mode: r() < 0.5 ? 'inkind' : 'cash', cost: int(0, 100000), paid: int(0, 100000) }).entries, o);
      } else if (k < 0.78 && date >= c.start) {
        const st = farmData(b.state, date).cycles.get(c.id).currentShares?.stakes || [];
        if (st.length > 1) b.addEntries(exitPartnerEntries(b.state, { cycleId: c.id, personId: pick(st).personId, date }).entries, o);
      } else if (k < 0.81 && date >= c.start) {
        const st = farmData(b.state, date).cycles.get(c.id).currentShares?.stakes || [];
        const from = pick(st).personId;
        const to = pick(people.filter((p) => p !== from));
        b.addEntries(sellStakeEntries(b.state, { cycleId: c.id, fromId: from, toId: to, date, part: { num: int(1, 3), den: 3 } }).entries, o);
      } else if (k < 0.85) {
        const e = pick(b.state.entries.filter((x) => !x.voided && ['expense', 'sale', 'log', 'payment', 'party.pay'].includes(x.kind)));
        if (e) b.voidEntry(e.id, 'اختبار', date, o);
      } else if (k < 0.88) {
        b.addEntry({ kind: 'count', item: 'birds', cycleId: c.id, date, qty: int(0, 5000) * 1000 }, o);
      } else if (k < 0.895) {
        // بيع طيور بالعدد (سعر الطائر) أو بالكيلو، وأحياناً فرزة متسجلة في اليومية.
        const n = int(1, 50);
        const perHead = r() < 0.5;
        const price = int(5000, 30000);
        const weight = int(1000, 100000);
        const amount = perHead ? n * price : Math.round((weight * price) / 1000);
        b.addEntry({ kind: 'sale', product: 'birds', date, qty: n * 1000, ...(perHead ? { per: 'head', price } : { weight, price }), amount, allocs: [{ cycleId: c.id, amount }], ...(r() < 0.3 ? { culled: true } : {}) }, o);
      } else if (k < 0.9) {
        const m = date.slice(0, 7);
        if (!b.state.closed.get(`cycle:${c.id}`)?.has(m)) b.dispatch('month.close', { scope: `cycle:${c.id}`, month: m }, o);
      }
    } catch (e) {
      if (!/مقفول|ليس شريكاً|غير صالح|لا يمكن|طيور|المدفوع|الحصص|شريك/.test(e.message)) throw e;
    }
  }
  return b;
}

// دفعات إضافية في آخر السنة لكل شريك (تقسيم على دورة واحدة).
function addPayments(b, seed) {
  const r = rng(seed + 99);
  const o = { now: '2026-12-31T10:00:00.000Z' };
  const data = farmData(b.state, TODAY);
  for (const C of data.cycles.values()) {
    for (const P of C.people.values()) {
      if (!P.everStake || r() < 0.3) continue;
      const amount = 1 + Math.floor(r() * 300000);
      b.addEntry({ kind: 'payment', personId: P.personId, dir: r() < 0.6 ? 'in' : 'out', date: '2026-11-30', amount, allocs: [{ cycleId: C.id, amount }] }, o);
    }
  }
}

function check(b, label) {
  const data = farmData(b.state, TODAY);
  for (const C of data.cycles.values()) {
    assert.equal(C.netAssets, C.positionsTotal + C.unallocated, `${label}: صافي أصول ${C.id} ≠ أرصدة الشركاء`);
    const byPerson = C.monthList.reduce((s, r) => s + Object.values(r.byPerson).reduce((a, v) => a + v, 0) + r.unallocated, 0);
    assert.equal(byPerson, C.totals.net, `${label}: أنصبة الشهور ≠ نتيجة ${C.id}`);
    const results = [...C.people.values()].reduce((s, p) => s + p.results, 0) + C.unallocated;
    assert.equal(results, C.totals.net, `${label}: نتائج الشركاء ≠ نتيجة ${C.id}`);
  }
  for (const inv of data.invoices) assert.ok(inv.outstanding >= 0 && inv.pieces.every((p) => p.left >= 0), `${label}: متبقي فاتورة سالب`);
  for (const P of data.parties.values()) {
    const ap = data.invoices.filter((i) => i.partyId === P.personId && i.dir === 'ap').reduce((s, i) => s + i.outstanding, 0);
    assert.equal(P.ap, ap, `${label}: رصيد المورد`);
  }
  const t = moneyTotals(data);
  assert.equal(t.cash, cashAt(b.state, TODAY), `${label}: النقدية المنسوبة ≠ النقدية المباشرة`);
  assert.equal(t.net, t.mine + t.unallocated, `${label}: صافي المدير`);
  for (const C of data.cycles.values()) {
    const t = C.totals;
    const ft = Object.values(t.feedByType);
    assert.equal(ft.reduce((s, x) => s + x.amount, 0), C.monthList.reduce((s, r) => s + (r.byCategory.feed?.amount || 0), 0), `${label}: مبالغ العلف بالأنواع ≠ بند العلف`);
    assert.equal(ft.reduce((s, x) => s + x.qty, 0), t.feedQty, `${label}: كميات العلف بالأنواع`);
    assert.equal(ft.reduce((s, x) => s + x.used, 0), C.monthList.reduce((s, r) => s + r.feedLogged, 0), `${label}: العلف المستهلك بالأنواع`);
    assert.ok(Object.values(t.producedByGrade).reduce((s, x) => s + x, 0) <= t.producedTrays, `${label}: الإنتاج بالأنواع أكبر من الإجمالي`);
    const sold = searchEntries(b.state, { status: 'active', cycleId: C.id, group: 'sale' }).totals.in;
    const spent = searchEntries(b.state, { status: 'active', cycleId: C.id, group: 'expense' }).totals.out;
    assert.equal(sold, t.sales, `${label}: بحث المبيعات ≠ مبيعات الدورة`);
    assert.equal(spent, t.expenses, `${label}: بحث المصروفات ≠ مصروفات الدورة`);
  }
  for (const e of b.state.entries) assert.equal(signOf(e), describeEntry(b.state, e).sign, `${label}: اتجاه ${e.kind} في البحث ≠ وصفه`);
  const rebuilt = farmData(new Book(b.events).state, TODAY);
  for (const [id, C] of data.cycles) {
    const R = rebuilt.cycles.get(id);
    assert.equal(R.netAssets, C.netAssets, `${label}: إعادة البناء`);
    assert.deepEqual([...R.people.values()].map((p) => [p.personId, p.position]), [...C.people.values()].map((p) => [p.personId, p.position]));
  }
}

test('الثوابت المحاسبية على 40 دفتراً عشوائياً', () => {
  for (let seed = 1; seed <= 40; seed++) {
    const b = randomBook(seed);
    addPayments(b, seed);
    check(b, `seed ${seed}`);
  }
});
