// منطق المزارع: الأرصدة، الآجل، التقسيم على الدورات، الحصص بالتاريخ، دخول/خروج الشركاء، الإقفال، المؤشرات.
import test from 'node:test';
import assert from 'node:assert/strict';
import { demoBook, opts, TODAY, L, Q, exp, one, eggs, pay } from './helpers.mjs';
import { farmData, cashAt, cycleStatement, personSummary, monthKpis } from '../../app/src/core/modules/farms/calc.js';
import { dashboard, moneyTotals } from '../../app/src/core/modules/farms/dashboard.js';
import { allocsByBirds, allocsByQty, exitPartnerEntries, joinPartnerEntries, openingEntries, sellStakeEntries, suggestPaymentAllocs } from '../../app/src/core/modules/farms/flows.js';
import { joinByBirds, removeStake, sellStake } from '../../app/src/core/modules/farms/shares-math.js';
import { allReminders } from '../../app/src/core/overview.js';

const pos = (b, cycleId, personId, today = TODAY) => farmData(b.state, today).cycles.get(cycleId).people.get(personId)?.position || 0;

test('أرصدة الشركاء والنقدية: دفعة + مصروف + بيع', () => {
  const b = demoBook();
  b.addEntry(pay('a', 'in', '2026-01-02', L(100000), one('c1', L(100000))), opts);
  b.addEntry(exp('2026-01-05', 'feed', L(60000), one('c1', L(60000)), { qty: Q(3) }), opts);
  b.addEntry(eggs('2026-02-10', 1000, L(150), one('c1', L(150000))), opts);
  const C = farmData(b.state, TODAY).cycles.get('c1');
  assert.equal(C.cash.total, L(100000 - 60000 + 150000));
  assert.equal(pos(b, 'c1', 'a'), L(100000 - 30000 + 75000));
  assert.equal(pos(b, 'c1', 'me'), L(-30000 + 75000));
  assert.equal(C.netAssets, C.positionsTotal);
});

test('الآجل: الفاتورة على دورتين والسداد يغطي الأقدم أولاً وينسب للدورة', () => {
  const b = demoBook();
  b.addEntry(exp('2026-01-05', 'feed', L(200000), [{ cycleId: 'c1', amount: L(160000), qty: Q(8) }, { cycleId: 'c2', amount: L(40000), qty: Q(2) }], { qty: Q(10), partyId: 'sup', paid: L(50000), due: '2026-03-05' }), opts);
  b.addEntry(exp('2026-02-05', 'feed', L(20000), one('c2', L(20000)), { qty: Q(1), partyId: 'sup', paid: 0 }), opts);
  b.addEntry({ kind: 'party.pay', partyId: 'sup', dir: 'out', amount: L(160000), date: '2026-02-15' }, opts);
  const d = farmData(b.state, TODAY);
  const P = d.parties.get('sup');
  assert.equal(P.ap, L(150000 + 20000 - 160000));
  assert.equal(P.advanceAp, 0);
  const c1 = d.cycles.get('c1');
  const c2 = d.cycles.get('c2');
  // الفاتورة الأولى اتسددت كلها (150 ألف) والباقي 10 آلاف من التانية (على c2)
  assert.equal(c1.ap, 0);
  assert.equal(c2.ap, L(10000));
  assert.equal(c1.cash.total + c2.cash.total + d.general.cash, cashAt(b.state, TODAY));
  for (const C of [c1, c2]) assert.equal(C.netAssets, C.positionsTotal);
  // سداد زيادة = دفعة مقدمة للمورد
  b.addEntry({ kind: 'party.pay', partyId: 'sup', dir: 'out', amount: L(15000), date: '2026-02-20' }, opts);
  const d2 = farmData(b.state, TODAY);
  assert.equal(d2.parties.get('sup').advanceAp, L(5000));
  assert.equal(d2.parties.get('sup').net, L(5000));
  const t = moneyTotals(d2);
  assert.equal(t.cash, cashAt(b.state, TODAY));
});

test('البيع الآجل لتاجر والتحصيل', () => {
  const b = demoBook();
  b.addEntry(eggs('2026-02-10', 1000, L(150), one('c1', L(150000)), { partyId: 'tr', paid: L(50000), due: '2026-02-20' }), opts);
  b.addEntry({ kind: 'party.pay', partyId: 'tr', dir: 'in', amount: L(30000), date: '2026-02-18' }, opts);
  const d = farmData(b.state, TODAY);
  assert.equal(d.parties.get('tr').ar, L(70000));
  assert.equal(d.cycles.get('c1').ar, L(70000));
  assert.equal(d.cycles.get('c1').cash.total, L(80000));
  const rem = allReminders(b.state, TODAY).find((r) => r.id.startsWith('due-'));
  assert.equal(rem.level, 'overdue');
});

test('التقسيم بعدد الطيور وبالكمية مجموعه = المبلغ', () => {
  const b = demoBook();
  const allocs = allocsByBirds(b.state, ['c1', 'c2'], '2026-01-10', L(10001), Q(5));
  assert.deepEqual(allocs.map((a) => a.amount).reduce((x, y) => x + y), L(10001));
  assert.equal(allocs[0].amount, L(8000.8));
  assert.equal(allocs.reduce((x, a) => x + a.qty, 0), Q(5));
  const q = allocsByQty(L(1000), [{ cycleId: 'c1', qty: Q(3) }, { cycleId: 'c2', qty: Q(1) }]);
  assert.deepEqual(q.map((a) => a.amount), [L(750), L(250)]);
  b.addEntry(exp('2026-01-10', 'vet', L(10001), allocs.map(({ birds, ...a }) => a), { qty: Q(5) }), opts);
  const d = farmData(b.state, TODAY);
  assert.equal(d.cycles.get('c1').totals.expenses + d.cycles.get('c2').totals.expenses, L(10001));
});

test('تحقق التقسيم: المجموع والكميات والآجل', () => {
  const b = demoBook();
  assert.throws(() => b.addEntry(exp('2026-01-10', 'vet', L(100), [{ cycleId: 'c1', amount: L(60) }, { cycleId: 'c2', amount: L(30) }]), opts), /مجموع التقسيم/);
  assert.throws(() => b.addEntry(exp('2026-01-10', 'feed', L(100), [{ cycleId: 'c1', amount: L(60), qty: Q(1) }, { cycleId: 'c2', amount: L(40), qty: Q(2) }], { qty: Q(2) }), opts), /مجموع الكميات/);
  assert.throws(() => b.addEntry(exp('2026-01-10', 'vet', L(100), one('c1', L(100)), { partyId: 'sup', paid: L(200) }), opts), /المدفوع/);
  assert.throws(() => b.addEntry(exp('2026-01-10', 'vet', L(100), one('c1', L(100)), { paid: L(50) }), opts), /المدفوع/);
  assert.throws(() => b.addEntry(pay('b', 'in', '2026-01-10', L(100), one('c1', L(100))), opts), /ليس شريكاً/);
});

test('الحصص من تاريخ: القيد قبل التغيير بالنسب القديمة وبعده بالجديدة', () => {
  const b = demoBook();
  b.addEntry({ kind: 'shares', cycleId: 'c1', date: '2026-02-15', from: '2026-02-15', stakes: [{ personId: 'me', num: 1, den: 4 }, { personId: 'a', num: 1, den: 4 }, { personId: 'b', num: 1, den: 2 }] }, opts);
  b.addEntry(exp('2026-02-14', 'vet', L(1000), one('c1', L(1000))), opts);
  b.addEntry(exp('2026-02-15', 'vet', L(1000), one('c1', L(1000))), opts);
  assert.equal(pos(b, 'c1', 'a'), -L(500 + 250));
  assert.equal(pos(b, 'c1', 'b'), -L(500));
  // قيد متأخر بتاريخ مارس على حساب يناير يتوزع بحصص يناير
  b.addEntry(exp('2026-03-01', 'vet', L(1000), one('c1', L(1000)), { month: '2026-01' }), opts);
  assert.equal(pos(b, 'c1', 'b'), -L(500));
});

test('دخول شريك بطيور: 1000 على 4000 = 20% والباقون يتصغّروا', () => {
  const next = joinByBirds([{ personId: 'me', num: 1, den: 2 }, { personId: 'a', num: 1, den: 2 }], 4000, 1000, 'b');
  assert.deepEqual(next, [{ personId: 'me', num: 2, den: 5 }, { personId: 'a', num: 2, den: 5 }, { personId: 'b', num: 1, den: 5 }]);
  const b = demoBook();
  b.addEntry(exp('2026-01-20', 'vet', L(1000), one('c1', L(1000))), opts);
  const { entries } = joinPartnerEntries(b.state, { cycleId: 'c1', personId: 'b', date: '2026-02-01', birds: 1000, mode: 'cash', cost: L(50000), paid: L(50000) });
  b.addEntries(entries, opts);
  b.addEntry(exp('2026-02-05', 'vet', L(1000), one('c1', L(1000))), opts);
  const C = farmData(b.state, TODAY).cycles.get('c1');
  assert.equal(C.birdsAt('2026-02-02'), 5000);
  // ب دفع تمن طيوره ومصروف ما بعد دخوله بنسبته بس
  assert.equal(pos(b, 'c1', 'b'), L(50000 - 50000 - 200));
  assert.equal(pos(b, 'c1', 'a'), -L(500 + 400));
  assert.equal(C.netAssets, C.positionsTotal);
});

test('خروج شريك: حصته تتوزع والتصفية = رصيده', () => {
  const b = demoBook();
  b.addEntry(pay('a', 'in', '2026-01-02', L(10000), one('c1', L(10000))), opts);
  b.addEntry(eggs('2026-02-10', 100, L(100), one('c1', L(10000))), opts);
  assert.deepEqual(removeStake([{ personId: 'me', num: 1, den: 4 }, { personId: 'a', num: 1, den: 4 }, { personId: 'b', num: 1, den: 2 }], 'a'), [{ personId: 'me', num: 1, den: 3 }, { personId: 'b', num: 2, den: 3 }]);
  const { entries, position } = exitPartnerEntries(b.state, { cycleId: 'c1', personId: 'a', date: '2026-02-20' });
  assert.equal(position, L(15000));
  b.addEntries(entries, opts);
  assert.equal(pos(b, 'c1', 'a'), 0);
  b.addEntry(eggs('2026-02-25', 100, L(100), one('c1', L(10000))), opts);
  assert.equal(pos(b, 'c1', 'a'), 0);
  assert.equal(pos(b, 'c1', 'me'), L(5000 + 10000));
});

test('بيع حصة: نص حصة أ لـ ب مع نقل نص رصيده', () => {
  assert.deepEqual(sellStake([{ personId: 'me', num: 1, den: 2 }, { personId: 'a', num: 1, den: 2 }], 'a', 'b', { num: 1, den: 2 }), [{ personId: 'me', num: 1, den: 2 }, { personId: 'a', num: 1, den: 4 }, { personId: 'b', num: 1, den: 4 }]);
  const b = demoBook();
  b.addEntry(pay('a', 'in', '2026-01-02', L(10000), one('c1', L(10000))), opts);
  const { entries, suggested } = sellStakeEntries(b.state, { cycleId: 'c1', fromId: 'a', toId: 'b', date: '2026-02-01', part: { num: 1, den: 2 } });
  assert.equal(suggested, L(5000));
  b.addEntries(entries, opts);
  assert.equal(pos(b, 'c1', 'a'), L(5000));
  assert.equal(pos(b, 'c1', 'b'), L(5000));
});

test('اقتراح تقسيم دفعة الشريك على دوراته', () => {
  const b = demoBook();
  b.upsert('cycle', { id: 'c3', farmId: 'f1', name: 'عنبر 3', kind: 'layer', startDate: '2026-02-01', birds: 2000, status: 'active' }, opts);
  b.addEntry({ kind: 'shares', cycleId: 'c3', date: '2026-02-01', from: '2026-02-01', stakes: [{ personId: 'me', num: 1, den: 2 }, { personId: 'a', num: 1, den: 2 }] }, opts);
  b.addEntry(pay('a', 'in', '2026-01-02', L(10000), one('c1', L(10000))), opts);
  b.addEntry(exp('2026-02-02', 'chicks', L(8000), one('c3', L(8000))), opts);
  assert.deepEqual(suggestPaymentAllocs(b.state, 'a', 'in', L(6000), TODAY), [{ cycleId: 'c3', amount: L(4000) }, { cycleId: 'c3', amount: L(2000) }].slice(0, 1).map((x) => ({ ...x, amount: L(6000) })));
  assert.deepEqual(suggestPaymentAllocs(b.state, 'a', 'out', L(3000), TODAY), [{ cycleId: 'c1', amount: L(3000) }]);
  // دفعة مقسمة على دورتين
  b.addEntry(pay('a', 'out', '2026-02-20', L(12000), [{ cycleId: 'c1', amount: L(10000) }, { cycleId: 'c3', amount: L(2000) }]), opts);
  const s = personSummary(farmData(b.state, TODAY), 'a');
  assert.equal(s.total, L(10000 - 4000 - 12000));
});

test('الإقفال: يمنع قيود الشهر في الدورة (حتى لو القيد مقسوم) وتغيير الحصص بأثر رجعي', () => {
  const b = demoBook();
  b.dispatch('month.close', { scope: 'cycle:c2', month: '2026-01' }, opts);
  assert.throws(() => b.addEntry(exp('2026-01-10', 'vet', L(100), [{ cycleId: 'c1', amount: L(50) }, { cycleId: 'c2', amount: L(50) }]), opts), /مقفول/);
  b.addEntry(exp('2026-01-10', 'vet', L(100), one('c1', L(100))), opts);
  assert.throws(() => b.addEntry({ kind: 'shares', cycleId: 'c2', date: '2026-01-15', from: '2026-01-15', stakes: [{ personId: 'me', num: 1, den: 1 }] }, opts), /مقفول/);
  b.addEntry({ kind: 'shares', cycleId: 'c2', date: '2026-02-01', from: '2026-02-01', stakes: [{ personId: 'me', num: 1, den: 1 }] }, opts);
  // الدفعات حرة ولا يمسها الإقفال
  b.addEntry(pay('me', 'in', '2026-01-10', L(100), one('c2', L(100))), opts);
});

test('الرصيد الافتتاحي رأسمالي لا يدخل ربح الشهر', () => {
  const b = demoBook();
  b.addEntries(openingEntries(b.state, { cycleId: 'c1', date: '2026-02-01', expenses: L(300000), sales: L(100000), partners: [{ personId: 'a', paid: L(150000), received: L(20000) }], birds: 3900 }), opts);
  b.addEntry(eggs('2026-02-10', 100, L(100), one('c1', L(10000))), opts);
  const C = farmData(b.state, TODAY).cycles.get('c1');
  const feb = C.months.get('2026-02');
  assert.equal(feb.opNet, L(10000));
  assert.equal(feb.capNet, L(100000 - 300000));
  assert.equal(C.birdsAt('2026-02-02'), 3900);
  assert.equal(pos(b, 'c1', 'a'), L(150000 - 20000 - 100000 + 5000));
});

test('الإنتاج المسجل أسبوعياً: النسبة على أيامه', () => {
  const b = demoBook();
  b.addEntry({ kind: 'log', cycleId: 'c1', date: '2026-02-07', days: 7, trays: Q(800), deaths: 4 }, opts);
  const C = farmData(b.state, TODAY).cycles.get('c1');
  const k = monthKpis(C.months.get('2026-02'), { kg: 1000 });
  assert.ok(Math.abs(k.producedPerDay - 800 / 7) < 1e-9);
  assert.ok(k.layRate > 0.8 && k.layRate < 0.9, `layRate ${k.layRate}`);
  assert.equal(C.birdsNow, 3996);
});

test('العلف: الجرد + المشترى + المستهلك المسجل ⇒ المخزون وكام يوم يكفي', () => {
  const b = demoBook();
  b.addEntry({ kind: 'count', item: 'feed', cycleId: 'c1', date: '2026-02-20', qty: Q(5) }, opts);
  b.addEntry(exp('2026-02-22', 'feed', L(20000), one('c1', L(20000)), { qty: Q(1) }), opts);
  for (const d of ['2026-02-25', '2026-02-26', '2026-02-27', '2026-02-28']) b.addEntry({ kind: 'log', cycleId: 'c1', date: d, feed: Q(0.5) }, opts);
  const f = farmData(b.state, TODAY).cycles.get('c1').feed;
  assert.equal(f.source, 'log');
  assert.equal(f.rate, Q(0.5));
  assert.equal(f.stock.estimate, Q(5 + 1 - 2));
  assert.equal(f.daysLeft, 8);
  const dash = dashboard(b.state, TODAY);
  const row = dash.feed.rows.find((r) => r.id === 'c1');
  assert.equal(row.need, Q(7));
  assert.equal(row.toBuy, Q(3));
});

test('التسمين: معامل التحويل وتكلفة الكيلو', () => {
  const b = demoBook();
  b.upsert('cycle', { id: 'br', farmId: 'f1', name: 'تسمين', kind: 'broiler', startDate: '2026-01-01', birds: 1000, status: 'active' }, opts);
  b.addEntry({ kind: 'shares', cycleId: 'br', date: '2026-01-01', from: '2026-01-01', stakes: [{ personId: 'me', num: 1, den: 1 }] }, opts);
  b.addEntry(exp('2026-01-05', 'feed', L(30000), one('br', L(30000)), { qty: Q(3.6) }), opts);
  b.addEntry({ kind: 'log', cycleId: 'br', date: '2026-01-20', deaths: 50 }, opts);
  b.addEntry({ kind: 'sale', product: 'birds', date: '2026-02-10', qty: Q(950), weight: Q(2000), price: L(80), amount: L(160000), allocs: one('br', L(160000)) }, opts);
  const C = farmData(b.state, TODAY).cycles.get('br');
  assert.equal(C.kpis.fcr, 1.8);
  assert.equal(C.kpis.avgWeight, 2000 / 950);
  assert.equal(C.kpis.costPerKg, L(15));
  assert.equal(C.birdsNow, 0);
  assert.equal(C.totals.net, L(130000));
  assert.equal(C.monthList.every((r) => r.pre), true);
});

test('تذكير الشهور المفتوحة وكشف حساب الشريك', () => {
  const b = demoBook();
  b.addEntry(exp('2026-01-10', 'vet', L(100), one('c1', L(100))), opts);
  b.addEntry(pay('a', 'in', '2026-01-02', L(1000), one('c1', L(1000))), opts);
  const r = allReminders(b.state, TODAY).find((x) => x.id.startsWith('close-c1'));
  assert.ok(r && r.level === 'overdue');
  const lines = cycleStatement(farmData(b.state, TODAY).cycles.get('c1'), 'a');
  assert.deepEqual(lines.map((l) => l.amount), [L(1000), -L(50)]);
  assert.equal(lines[lines.length - 1].balance, L(950));
});

test('الشاشة المجمّعة: ثابت السيولة = أرصدة الشركاء', () => {
  const b = demoBook();
  b.addEntry(pay('a', 'in', '2026-01-02', L(100000), one('c1', L(100000))), opts);
  b.addEntry(exp('2026-01-05', 'feed', L(200000), [{ cycleId: 'c1', amount: L(160000), qty: Q(8) }, { cycleId: 'c2', amount: L(40000), qty: Q(2) }], { qty: Q(10), partyId: 'sup', paid: L(50000) }), opts);
  b.addEntry(eggs('2026-02-10', 1000, L(150), one('c1', L(150000)), { partyId: 'tr', paid: L(100000) }), opts);
  const d = dashboard(b.state, TODAY);
  const t = d.totals;
  assert.equal(t.cash, cashAt(b.state, TODAY));
  assert.equal(t.net, t.mine + t.unallocated);
  assert.equal(t.payables, L(150000));
  assert.equal(t.receivables, L(50000));
  assert.ok(d.rows.length === 2);
});

test('تصدير الإكسيل: الشيتات والأرقام بالجنيه', async () => {
  const { workbookSheets } = await import('../../app/src/core/modules/farms/export.js');
  const { buildXlsx } = await import('../../app/src/core/xlsx.js');
  const b = demoBook();
  b.addEntry(pay('a', 'in', '2026-01-02', L(1000), one('c1', L(1000))), opts);
  b.addEntry(exp('2026-01-05', 'feed', L(600), one('c1', L(600)), { partyId: 'sup', paid: 0 }), opts);
  const sheets = workbookSheets(b.state, TODAY);
  assert.deepEqual(sheets.map((s) => s.name), ['الملخص', 'الدورات', 'الشركاء', 'الآجل', 'الشهور', 'الحركات']);
  const partner = sheets[2].rows.find((r) => r[0] === 'شريك أ');
  assert.equal(partner[8], 1000 - 300);
  const bytes = buildXlsx(sheets);
  assert.ok(bytes.length > 1000 && bytes[0] === 0x50 && bytes[1] === 0x4b);
});

test('خروج في نفس يوم قيود: التصفية بعد تطبيق حصص الخروج فيصبح الرصيد صفراً', () => {
  const b = demoBook();
  b.addEntry(pay('a', 'in', '2026-01-02', L(1000), one('c1', L(1000))), opts);
  b.addEntry(exp('2026-02-20', 'labor', L(600), one('c1', L(600))), opts);
  const { entries, position } = exitPartnerEntries(b.state, { cycleId: 'c1', personId: 'a', date: '2026-02-20' });
  assert.equal(position, L(1000));
  b.addEntries(entries, opts);
  assert.equal(pos(b, 'c1', 'a'), 0);
  assert.equal(pos(b, 'c1', 'me'), -L(600));
});

test('جرد النقدية: الفرق عن المحسوب يظهر تنبيهاً', () => {
  const b = demoBook();
  b.addEntry(pay('a', 'in', '2026-01-02', L(1000), one('c1', L(1000))), opts);
  b.addEntry({ kind: 'count', item: 'cash', date: '2026-01-03', amount: L(900) }, opts);
  const d = dashboard(b.state, TODAY);
  assert.deepEqual(d.cashCheck, { date: '2026-01-03', reported: L(900), expected: L(1000), diff: -L(100) });
  assert.ok(d.alerts.some((a) => /عجز 100/.test(a.title)));
});

test('Drive: إنشاء ملف إكسيل بطلب multipart ثنائي', async () => {
  const { driveCreateFile } = await import('../../app/src/core/drive.js');
  let req = null;
  const fetchFn = async (url, init) => {
    req = { url, init };
    return { ok: true, status: 200, json: async () => ({ id: 'F1', modifiedTime: 'x' }) };
  };
  const r = await driveCreateFile({ token: 'T', name: 'farms-book-2026-11.xlsx', mime: 'application/x', bytes: new Uint8Array([80, 75, 3, 4]), fetchFn });
  assert.equal(r.fileId, 'F1');
  assert.match(req.url, /^https:\/\/www\.googleapis\.com\/upload\/drive\/v3\/files\?uploadType=multipart/);
  assert.equal(req.init.headers.Authorization, 'Bearer T');
  const text = await req.init.body.text();
  assert.match(text, /farms-book-2026-11\.xlsx/);
  assert.ok(text.includes('PK\u0003\u0004'));
});
