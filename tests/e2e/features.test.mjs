// باقي العمليات بالواجهة: دفعة مقسومة على دورتين (بالاقتراح)، خروج شريك، بيع حصة، بداية من الدفتر،
// مصروف على تربية مشتركة، جرد علف، بيع طيور تسمين بالوزن. البيانات الأولية تُزرع مباشرة في الدفتر.
import test from 'node:test';
import assert from 'node:assert/strict';
import { launch, openApp, go, sheet } from './helpers.mjs';

const fieldOf = (scope, label) => scope.locator('.field').filter({ has: scope.page().locator(`label:text-is("${label}")`) }).first();
async function pick(page, scope, label, option) {
  await fieldOf(scope, label).locator('.pick-btn').first().click();
  await page.locator('.sheet').last().locator('.pick-opt', { hasText: option }).first().click();
}
const waitClosed = (page) => page.waitForFunction(() => !document.querySelector('.sheet'));
// ملخص للحسابات من داخل الصفحة (CSP تمنع eval، فكل استعلام دالة مستقلة).
const summary = (page) =>
  page.evaluate(async () => {
    const { farmData } = await import('./src/core/modules/farms/calc.js');
    const d = farmData(window.__fb.store.state);
    const C = (id) => d.cycles.get(id);
    return {
      aPos: ['c1', 'c2'].map((id) => C(id).people.get('a').position),
      stakes: C('c1').currentShares.stakes.map((x) => [x.personId, x.num, x.den]),
      b: C('c1').people.get('bb')?.position ?? null,
      diff: C('c1').netAssets - C('c1').positionsTotal,
      brBirds: C('br').birdsNow,
      brNet: C('br').totals.net,
    };
  });

async function seed(page) {
  await page.evaluate(() =>
    window.__fb.store.run((b) => {
      b.upsert('person', { id: 'a', name: 'شريك أ' });
      b.upsert('person', { id: 'bb', name: 'شريك ب' });
      b.upsert('farm', { id: 'f', name: 'مزرعة' });
      b.upsert('cycle', { id: 'c1', farmId: 'f', name: 'عنبر 1', kind: 'layer', startDate: '2026-08-01', birds: 3000, status: 'active' });
      b.upsert('cycle', { id: 'c2', farmId: 'f', name: 'عنبر 2', kind: 'layer', startDate: '2026-08-01', birds: 1000, status: 'active' });
      b.upsert('cycle', { id: 'br', farmId: 'f', name: 'تسمين 1', kind: 'broiler', startDate: '2026-10-01', birds: 2000, status: 'active' });
      for (const id of ['c1', 'c2']) b.addEntry({ kind: 'shares', cycleId: id, date: '2026-08-01', from: '2026-08-01', stakes: [{ personId: 'me', num: 1, den: 2 }, { personId: 'a', num: 1, den: 2 }] });
      b.addEntry({ kind: 'shares', cycleId: 'br', date: '2026-10-01', from: '2026-10-01', stakes: [{ personId: 'me', num: 1, den: 1 }] });
      b.addEntry({ kind: 'expense', category: 'chicks', date: '2026-08-01', amount: 4000000, allocs: [{ cycleId: 'c1', amount: 3000000 }, { cycleId: 'c2', amount: 1000000 }] });
      b.upsert('batch', { id: 'bt', name: 'تربية مشتركة 1', cycleIds: ['c1', 'c2'] });
    }),
  );
}

test('دفعة مقسومة، خروج وبيع حصة، بداية من الدفتر، تربية مشتركة، جرد، بيع تسمين', async () => {
  const t = await launch();
  const { page, errors } = t;
  try {
    await openApp(page, t.url);
    await seed(page);

    // ----- دفعة شريك أ: الاقتراح يقسمها على الدورتين اللي عليه فيهم -----
    await go(page, '#/person/a');
    await page.getByRole('button', { name: 'دفع لي' }).click();
    let s = sheet(page);
    await s.getByLabel('المبلغ', { exact: true }).fill('20000');
    await s.getByLabel('المبلغ', { exact: true }).dispatchEvent('change');
    await page.waitForTimeout(100);
    assert.equal(await s.locator('.lines .line').count(), 2);
    await s.getByRole('button', { name: 'حفظ الدفعة' }).click();
    await waitClosed(page);
    assert.deepEqual((await summary(page)).aPos, [0, 0]);

    // ----- مصروف على التربية المشتركة: يتقسم بعدد الطيور -----
    await go(page, '#/cycle/c1');
    await page.getByRole('button', { name: 'مصروف' }).click();
    s = sheet(page);
    await pick(page, s, 'البند', 'أجور');
    await s.getByLabel('المبلغ').fill('8000');
    await s.locator('.chip', { hasText: 'تربية مشتركة' }).click();
    await s.getByRole('button', { name: 'حفظ المصروف' }).click();
    await waitClosed(page);
    const split = await page.evaluate(() => window.__fb.store.state.entries.filter((e) => e.kind === 'expense').pop().allocs.map((a) => a.amount));
    assert.deepEqual(split, [600000, 200000]);

    // ----- بيع حصة: نص حصة أ في عنبر 1 لـ ب -----
    await go(page, '#/cycle/c1/partners');
    await page.getByRole('button', { name: 'بيع حصة' }).click();
    s = sheet(page);
    await pick(page, s, 'البائع', 'شريك أ');
    await pick(page, s, 'المشتري', 'شريك ب');
    await s.getByLabel('الجزء المباع من حصته').fill('50');
    await page.waitForTimeout(100);
    assert.match(await s.locator('.card').innerText(), /شريك ب 1\/4 · 25%/);
    await s.getByRole('button', { name: 'تسجيل البيع' }).click();
    await waitClosed(page);

    // ----- خروج شريك ب بتصفية رصيده -----
    await page.getByRole('button', { name: 'خروج شريك' }).click();
    s = sheet(page);
    await pick(page, s, 'الشريك', 'شريك ب');
    await page.waitForTimeout(100);
    assert.match(await s.locator('.card').innerText(), /النسب بعد خروجه/);
    await s.getByRole('button', { name: 'تسجيل الخروج' }).click();
    await waitClosed(page);
    const last = await summary(page);
    assert.deepEqual(last.stakes, [['me', 2, 3], ['a', 1, 3]]);
    assert.equal(last.b, 0);
    assert.equal(last.diff, 0);

    // ----- بداية من الدفتر لدورة التسمين -----
    await go(page, '#/cycle/br/partners');
    await page.getByRole('button', { name: 'بداية من الدفتر' }).click();
    s = sheet(page);
    await s.getByLabel('من تاريخ').fill('2026-11-01');
    await s.getByLabel('إجمالي المصروفات لحد دلوقتي').fill('90000');
    await s.getByLabel('عدد الطيور الحالي').fill('1950');
    await s.getByRole('button', { name: 'حفظ البداية' }).click();
    await waitClosed(page);

    // ----- جرد علف -----
    await go(page, '#/cycle/br/feed');
    await page.getByRole('button', { name: 'جرد العلف' }).click();
    s = sheet(page);
    await s.getByLabel('التاريخ').fill('2026-11-20');
    await s.getByLabel('العلف الموجود في المخزن (طن)').fill('2.5');
    await s.getByRole('button', { name: 'حفظ الجرد' }).click();
    await waitClosed(page);

    // ----- بيع طيور التسمين بالوزن -----
    await go(page, '#/cycle/br');
    await page.getByRole('button', { name: 'بيع', exact: true }).click();
    s = sheet(page);
    await s.locator('.chip', { hasText: 'بيع طيور' }).click();
    await s.getByLabel('التاريخ').fill('2026-11-25');
    await s.getByLabel('عدد الطيور').fill('1950');
    await s.getByLabel('الوزن (كجم)').fill('4000');
    await s.getByLabel('سعر الكيلو').fill('75');
    await s.getByRole('button', { name: 'حفظ البيع' }).click();
    await waitClosed(page);
    const br = await summary(page);
    assert.equal(br.brBirds, 0);
    assert.equal(br.brNet, 30000000 - 9000000);
    await go(page, '#/cycle/br/kpis');
    assert.match(await page.locator('#screen').innerText(), /تكلفة الكيلو/);
    assert.deepEqual(errors, []);
  } finally {
    await t.close();
  }
});
