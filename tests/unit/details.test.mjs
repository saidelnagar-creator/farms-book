// التفاصيل الإضافية: أنواع العلف، اليومية بأنواع البيض والفرز، بيع الطيور بالعدد، المورد/التاجر في الكاش،
// تعاملات الطرف، البحث والفلترة، والنسخة النصية السريعة.
import test from 'node:test';
import assert from 'node:assert/strict';
import 'fake-indexeddb/auto';
import { demoBook, opts, TODAY, L, Q, exp, one, eggs } from './helpers.mjs';
import { Book, seedEvents } from '../../app/src/core/book.js';
import { describeEntry } from '../../app/src/core/engine.js';
import { farmData, cashAt, monthKpis, unitPriceStats } from '../../app/src/core/modules/farms/calc.js';
import { priceHistory } from '../../app/src/core/modules/farms/dashboard.js';
import { workbookSheets } from '../../app/src/core/modules/farms/export.js';
import { feedTypesOf, normalizeAr, partyActivity, searchEntries } from '../../app/src/core/modules/farms/reports.js';
import { checksumOf, exportDoc, exportText, parseBackup } from '../../app/src/core/backup.js';
import { decryptBackup, encryptBackup } from '../../app/src/core/crypto-backup.js';
import { sha256, sha256Async } from '../../app/src/core/sha256.js';
import { stableStringify } from '../../app/src/core/util.js';
import { Store } from '../../app/src/storage/store.js';

const C1 = (b) => farmData(b.state, TODAY).cycles.get('c1');

test('أنواع العلف: التحقق، المتوسط لكل نوع، والمستهلك المسجل', () => {
  const b = demoBook();
  assert.throws(() => b.addEntry(exp('2026-01-05', 'vet', L(100), one('c1', L(100)), { feedType: 'layer' }), opts), /لبند العلف فقط/);
  assert.throws(() => b.addEntry(exp('2026-01-05', 'feed', L(100), one('c1', L(100)), { feedType: 'xx' }), opts), /نوع العلف غير موجود/);
  b.addEntry(exp('2026-01-05', 'feed', L(30000), one('c1', L(30000)), { qty: Q(2), price: L(15000), feedType: 'starter' }), opts);
  b.addEntry(exp('2026-01-20', 'feed', L(16000), one('c1', L(16000)), { qty: Q(1), price: L(16000), feedType: 'grower' }), opts);
  b.addEntry(exp('2026-02-03', 'feed', L(14000), one('c1', L(14000)), { qty: Q(1), price: L(14000) }), opts);
  b.addEntry({ kind: 'log', cycleId: 'c1', date: '2026-01-10', feed: Q(0.5), feedType: 'starter' }, opts);
  assert.throws(() => b.addEntry({ kind: 'log', cycleId: 'c1', date: '2026-01-11', deaths: 1, feedType: 'starter' }, opts), /نوع العلف/);
  const st = unitPriceStats(b.state, 'feed', '2026-02-28', { feedType: 'starter' });
  assert.equal(st.avg, L(15000));
  assert.equal(unitPriceStats(b.state, 'feed', '2026-02-28').avg, L(15000)); // (30+16+14) ÷ 4
  const rows = feedTypesOf(C1(b));
  const starter = rows.find((r) => r.feedType === 'starter');
  assert.deepEqual([starter.qty, starter.amount, starter.avg, starter.used], [Q(2), L(30000), L(15000), Q(0.5)]);
  assert.equal(rows.find((r) => r.feedType === null).qty, Q(1)); // غير محدد
  assert.equal(rows.reduce((s, r) => s + r.amount, 0), C1(b).totals.feedAmount);
  const ph = priceHistory(b.state, 3, TODAY);
  assert.equal(ph.find((r) => r.month === '2026-01').feedByType.grower, L(16000));
});

test('اليومية: الإنتاج بأنواع البيض لازم مجموعه = الإجمالي، والفرز يخصم من الطيور', () => {
  const b = demoBook();
  assert.throws(() => b.addEntry({ kind: 'log', cycleId: 'c1', date: '2026-02-10', trays: Q(100), grades: { normal: Q(90), broken: Q(5) } }, opts), /مجموع الأنواع/);
  assert.throws(() => b.addEntry({ kind: 'log', cycleId: 'c1', date: '2026-02-10', trays: Q(10), grades: { xx: Q(10) } }, opts), /نوع البيض/);
  b.addEntry({ kind: 'log', cycleId: 'c1', date: '2026-02-10', trays: Q(100), grades: { normal: Q(90), double: Q(4), broken: Q(6) }, deaths: 5, culls: 20 }, opts);
  b.addEntry({ kind: 'log', cycleId: 'c1', date: '2026-02-11', trays: Q(95), deaths: 1 }, opts);
  const C = C1(b);
  const r = C.months.get('2026-02');
  assert.equal(r.culls, 20);
  assert.equal(r.producedTrays, Q(195));
  assert.deepEqual(r.producedByGrade, { normal: Q(90), double: Q(4), broken: Q(6) });
  assert.equal(C.birdsAt('2026-02-12'), 4000 - 5 - 20 - 1);
  assert.equal(monthKpis(r).culls, 20);
  assert.equal(C.totals.culls, 20);
  assert.ok(C.kpis.cullRate > 0);
  // بيع الفرزة المتسجلة ما يخصمش تاني، والبيع العادي يخصم.
  b.addEntry({ kind: 'sale', product: 'birds', date: '2026-02-15', qty: Q(20), per: 'head', price: L(80), amount: L(1600), allocs: one('c1', L(1600)), culled: true }, opts);
  assert.equal(C1(b).birdsAt('2026-02-16'), 4000 - 26);
  b.addEntry({ kind: 'sale', product: 'birds', date: '2026-02-16', qty: Q(10), weight: Q(18), price: L(70), amount: L(1260), allocs: one('c1', L(1260)) }, opts);
  assert.equal(C1(b).birdsAt('2026-02-17'), 4000 - 36);
  assert.throws(() => b.addEntry({ kind: 'sale', product: 'eggs', grade: 'normal', date: '2026-02-16', qty: Q(1), price: L(100), amount: L(100), allocs: one('c1', L(100)), culled: true }, opts), /الفرز/);
});

test('بيع الطيور بالعدد: العدد × سعر الطائر، وسعر الكيلو من البيع اللي له وزن بس', () => {
  const b = demoBook();
  assert.throws(() => b.addEntry({ kind: 'sale', product: 'birds', date: '2026-02-15', qty: Q(10), per: 'head', price: L(80), amount: L(900), allocs: one('c2', L(900)) }, opts), /سعر الطائر/);
  b.addEntry({ kind: 'sale', product: 'birds', date: '2026-02-15', qty: Q(10), per: 'head', price: L(80), amount: L(800), allocs: one('c2', L(800)) }, opts);
  b.addEntry({ kind: 'sale', product: 'birds', date: '2026-02-16', qty: Q(5), weight: Q(10), price: L(70), amount: L(700), allocs: one('c2', L(700)) }, opts);
  const k = farmData(b.state, TODAY).cycles.get('c2').kpis;
  assert.equal(k.pricePerKg, L(70));
  assert.match(describeEntry(b.state, b.state.entries.at(-2)).title, /10 طائر × 80 للطائر/);
});

test('المورد/التاجر في الكاش: بلا فاتورة آجل، والنقدية صحيحة، وتعاملات الطرف بمتوسط السعر', () => {
  const b = demoBook();
  b.addEntry(exp('2026-01-05', 'feed', L(30000), one('c1', L(30000)), { qty: Q(2), feedType: 'layer', partyId: 'sup', paid: L(30000) }), opts);
  b.addEntry(exp('2026-02-05', 'feed', L(16000), one('c1', L(16000)), { qty: Q(1), feedType: 'layer', partyId: 'sup', paid: 0 }), opts);
  b.addEntry(eggs('2026-02-10', 100, L(150), one('c1', L(15000)), { partyId: 'tr', paid: L(15000) }), opts);
  b.addEntry(eggs('2026-02-12', 300, L(140), one('c1', L(42000)), { partyId: 'tr', paid: L(2000) }), opts);
  b.addEntry({ kind: 'party.pay', partyId: 'tr', dir: 'in', amount: L(10000), date: '2026-02-20' }, opts);
  const d = farmData(b.state, TODAY);
  assert.equal(d.invoices.length, 2); // الكاش ما يعملش فاتورة
  assert.equal(d.parties.get('sup').ap, L(16000));
  assert.equal(d.cycles.get('c1').cash.total + d.general.cash, cashAt(b.state, TODAY));
  const sup = partyActivity(b.state, 'sup');
  assert.equal(sup.totals.bought, L(46000));
  assert.equal(sup.totals.boughtCash, L(30000));
  assert.equal(sup.buys.length, 1);
  assert.equal(sup.buys[0].avg, Math.round(L(46000) / 3));
  assert.deepEqual(sup.buys[0].last, { date: '2026-02-05', price: L(16000) });
  const tr = partyActivity(b.state, 'tr');
  assert.equal(tr.sales[0].qty, Q(400));
  assert.equal(tr.sales[0].avg, Math.round(L(57000) / 400));
  assert.equal(tr.totals.collected, L(10000));
  const feb = partyActivity(b.state, 'tr', { from: '2026-02-11', to: '2026-02-28' });
  assert.equal(feb.totals.sold, L(42000));
  assert.equal(feb.entries.length, 2);
});

test('البحث: توحيد الكتابة، الفلاتر، ونصيب الدورة في الإجمالي', () => {
  const b = demoBook();
  b.addEntry(exp('2026-01-05', 'feed', L(1000), [{ cycleId: 'c1', amount: L(800), qty: Q(4) }, { cycleId: 'c2', amount: L(200), qty: Q(1) }], { qty: Q(5), feedType: 'layer', partyId: 'sup', paid: 0, note: 'فاتورة المطحنة' }), opts);
  b.addEntry(eggs('2026-02-10', 100, L(150), one('c1', L(15000)), { partyId: 'tr', paid: L(15000) }), opts);
  b.addEntry(exp('2026-02-11', 'labor', L(500), one('c2', L(500))), opts);
  const v = b.addEntry(exp('2026-02-12', 'vet', L(70), one('c2', L(70))), opts);
  b.voidEntry(v.id, 'غلط', '2026-02-12', opts);
  assert.equal(normalizeAr('أُجور الإدارة ٢٠٢٦'), 'اجور الاداره 2026');
  const q = (f) => searchEntries(b.state, { status: 'active', ...f });
  assert.equal(q({ q: 'المطحنه' }).entries.length, 1);
  assert.equal(q({ q: 'علف بياض' }).entries.length, 1);
  assert.equal(q({ q: 'مورد ١٠٠٠' }).entries.length, 1); // اسم المورد + المبلغ بالأرقام الهندية
  assert.equal(q({ q: 'تاجر' }).entries.length, 1);
  assert.equal(q({ group: 'expense' }).totals.out, L(1500));
  assert.equal(q({ group: 'expense', cycleId: 'c2' }).totals.out, L(700)); // نصيب c2 من الفاتورة + الأجور
  assert.equal(q({ farmId: 'f1', group: 'expense' }).totals.out, L(1500));
  assert.equal(q({ personId: 'sup' }).entries.length, 1);
  assert.equal(q({ feedType: 'layer' }).entries.length, 1);
  assert.equal(q({ credit: true }).entries.length, 1);
  assert.equal(q({ from: '2026-02-01', to: '2026-02-28' }).entries.length, 2);
  assert.equal(searchEntries(b.state, { status: 'voided' }).entries.length, 1);
  assert.equal(searchEntries(b.state, { status: 'all', group: 'expense' }).totals.out, L(1500)); // الملغى لا يدخل الإجمالي
  const all = q({ group: 'sale' });
  assert.deepEqual([all.totals.in, all.totals.count], [L(15000), 1]);
  // تغيير اسم الطرف يظهر في البحث فوراً (نص البحث المحفوظ يتجدد).
  b.upsert('person', { id: 'sup', name: 'مطحنة الأمل' }, opts);
  assert.equal(q({ q: 'الامل' }).entries.length, 1);
  assert.equal(q({ q: 'مورد علف' }).entries.length, 0);
  // الترتيب: الأحدث أولاً
  const dates = q({}).entries.map((e) => e.date);
  assert.deepEqual(dates, dates.slice().sort().reverse());
});

test('الإكسيل: أعمدة الإنتاج والفرز والعلف المسجل', () => {
  const b = demoBook();
  b.addEntry({ kind: 'log', cycleId: 'c1', date: '2026-02-10', trays: Q(100), deaths: 2, culls: 7, feed: Q(0.4) }, opts);
  const months = workbookSheets(b.state, TODAY).find((s) => s.name === 'الشهور').rows;
  const head = months[0];
  const row = months.find((r) => r[1] === '2026-02');
  assert.equal(row[head.indexOf('الفرز')], 7);
  assert.equal(row[head.indexOf('أطباق منتجة')], 100);
  assert.equal(row[head.indexOf('علف مستهلك (مسجل)')], 0.4);
});

test('النسخة النصية السريعة = نفس مستند التصدير ونفس الـ checksum، وتتقرا وتتفك تشفيرها', async () => {
  const b = demoBook();
  b.addEntry(exp('2026-01-05', 'feed', L(1000), one('c1', L(1000)), { note: 'ملاحظة "بعلامات" \\ و\nسطر' }), opts);
  const events = b.events;
  assert.equal(checksumOf(1, events), sha256(stableStringify({ schemaVersion: 1, events })));
  assert.equal(await sha256Async('abc'), sha256('abc'));
  const now = '2026-03-01T00:00:00.000Z';
  const doc = exportDoc(events, { now, deviceId: 'd1', note: 'x' });
  const res = await exportText(events, { now, deviceId: 'd1', note: 'x', state: b.state });
  assert.equal(res.checksum, doc.checksum);
  assert.deepEqual(JSON.parse(res.text), JSON.parse(JSON.stringify(doc)));
  const parsed = parseBackup(res.text);
  assert.equal(parsed.doc.events.length, events.length);
  const enc = await encryptBackup(res.text, 'secret1', { exportedAt: res.exportedAt, iterations: 1000 });
  assert.equal(enc.exportedAt, now);
  const back = await decryptBackup(enc, 'secret1');
  assert.equal(parseBackup(back).doc.events.length, events.length);
});

test('القوائم الافتراضية الجديدة توصل لقاعدة قديمة عند الفتح بدون ما تمس المعدَّل', async () => {
  const name = 't-seeds-backfill';
  const s = await Store.open({ dbName: name });
  // قاعدة «قديمة»: بلا أنواع العلف، ونوع واحد موجود باسم معدَّل.
  const old = seedEvents().filter((ev) => ev.data.kind !== 'feedType');
  const renamed = new Book(old);
  renamed.upsert('feedType', { id: 'layer', name: 'بياض مركز' }, opts);
  await s._writeAll(renamed.events, { schemaVersion: s.meta.schemaVersion });
  s.close();
  const s2 = await Store.open({ dbName: name });
  const types = s2.state.entities.get('feedType');
  assert.equal(types.get('layer').name, 'بياض مركز');
  assert.ok(types.get('starter') && types.get('grower'));
  const n = s2.events.length;
  s2.close();
  const s3 = await Store.open({ dbName: name });
  assert.equal(s3.events.length, n); // مرة واحدة بس
  s3.close();
});

test('مسح حقل (إلغاء الإخفاء) يفضل بعد النسخة الاحتياطية', () => {
  const b = Book.seeded();
  b.upsert('feedType', { id: 'layer', archived: true }, opts);
  b.upsert('feedType', { id: 'layer', archived: undefined }, opts);
  assert.ok(!b.state.entities.get('feedType').get('layer').archived);
  const restored = new Book(parseBackup(JSON.stringify(exportDoc(b.events))).doc.events);
  assert.ok(!restored.state.entities.get('feedType').get('layer').archived);
});
