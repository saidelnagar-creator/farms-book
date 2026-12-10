// التفاصيل الإضافية بالواجهة: نوع العلف والمورد في فاتورة كاش، اليومية بأنواع البيض والفرز ونوع العلف،
// بيع فرزة بالعدد، البحث والفلترة في كل الحركات، وتعاملات التاجر (الكميات ومتوسط السعر).
import test from 'node:test';
import assert from 'node:assert/strict';
import { launch, openApp, go, sheet } from './helpers.mjs';

const fieldOf = (scope, label) => scope.locator('.field').filter({ has: scope.page().locator(`label:text-is("${label}")`) }).first();
async function pick(page, scope, label, option) {
  await fieldOf(scope, label).locator('.pick-btn').first().click();
  await page.locator('.sheet').last().locator('.pick-opt', { hasText: option }).first().click();
}
const waitClosed = (page) => page.waitForFunction(() => !document.querySelector('.sheet'));
const lastEntry = (page, kind) => page.evaluate((k) => window.__fb.store.state.entries.filter((e) => e.kind === k && !e.voided).pop(), kind);
const screenText = (page) => page.locator('#screen').innerText();

async function seed(page) {
  await page.evaluate(() =>
    window.__fb.store.run((b) => {
      b.upsert('person', { id: 'sup', name: 'مورد العلف', supplier: true });
      b.upsert('person', { id: 'tr', name: 'تاجر الفرزة', customer: true });
      b.upsert('farm', { id: 'f', name: 'مزرعة' });
      b.upsert('cycle', { id: 'c1', farmId: 'f', name: 'عنبر 1', kind: 'layer', startDate: '2026-08-01', birds: 3000, status: 'active' });
      b.addEntry({ kind: 'shares', cycleId: 'c1', date: '2026-08-01', from: '2026-08-01', stakes: [{ personId: 'me', num: 1, den: 1 }] });
      for (let i = 0; i < 70; i++) b.addEntry({ kind: 'expense', category: 'labor', date: '2026-09-01', amount: 10000 + i, allocs: [{ cycleId: 'c1', amount: 10000 + i }], note: `أجر ${i}` });
    }),
  );
}

test('نوع العلف والمورد في الكاش، اليومية بالأنواع والفرز، بيع فرزة، البحث، وتعاملات التاجر', async () => {
  const t = await launch();
  const { page, errors } = t;
  try {
    await openApp(page, t.url);
    await seed(page);

    // ----- فاتورة علف «نامي» كاش باسم المورد -----
    await go(page, '#/cycle/c1');
    await page.getByRole('button', { name: 'مصروف', exact: true }).click();
    let s = sheet(page);
    await s.getByLabel('التاريخ').fill('2026-10-05');
    await pick(page, s, 'نوع العلف', 'نامي');
    await s.getByLabel('الكمية (طن)').fill('2');
    await s.getByLabel('سعر الطن').fill('15000');
    await pick(page, s, 'المورد (اختياري)', 'مورد العلف');
    assert.match(await s.locator('.price-review').innerText(), /نامي/);
    await s.getByRole('button', { name: 'حفظ المصروف' }).click();
    await waitClosed(page);
    let e = await lastEntry(page, 'expense');
    assert.deepEqual([e.feedType, e.partyId, e.paid, e.amount], ['grower', 'sup', 3000000, 3000000]);

    // ----- اليومية بأنواع البيض + الفرز + العلف (النوع مقترح من آخر شراء للدورة) -----
    await go(page, '#/');
    await page.getByRole('button', { name: 'إنتاج اليوم' }).click();
    s = sheet(page);
    await s.getByLabel('التاريخ').fill('2026-10-10');
    await s.locator('.chip', { hasText: 'بأنواع البيض' }).click();
    const line = s.locator('.lines .line').first();
    await line.getByLabel('عادي (طبق)').fill('90');
    await line.getByLabel('كسر / فرز (طبق)').fill('5');
    assert.match(await line.innerText(), /الإجمالي 95 طبق/);
    await line.getByLabel('النافق').fill('3');
    await line.getByLabel('الفرز', { exact: true }).fill('20');
    await line.getByLabel('العلف المستهلك (طن)').fill('0.4');
    await s.getByRole('button', { name: 'حفظ' }).click();
    await waitClosed(page);
    e = await lastEntry(page, 'log');
    assert.deepEqual([e.trays, e.grades, e.deaths, e.culls, e.feed, e.feedType], [95000, { normal: 90000, broken: 5000 }, 3, 20, 400, 'grower']);

    // ----- بيع الفرزة بالعدد (ما يتخصمش من الطيور تاني) -----
    await go(page, '#/cycle/c1');
    await page.getByRole('button', { name: 'بيع', exact: true }).click();
    s = sheet(page);
    await s.locator('.chip', { hasText: 'بيع طيور' }).click();
    await s.locator('.chip', { hasText: 'بالعدد' }).click();
    await s.getByLabel('التاريخ').fill('2026-10-12');
    await s.getByLabel('عدد الطيور').fill('20');
    await s.getByLabel('سعر الطائر').fill('80');
    await s.locator('.check', { hasText: 'فرزة متسجلة' }).locator('input').check();
    await pick(page, s, 'التاجر (اختياري)', 'تاجر الفرزة');
    await s.getByRole('button', { name: 'حفظ البيع' }).click();
    await waitClosed(page);
    e = await lastEntry(page, 'sale');
    assert.deepEqual([e.per, e.qty, e.price, e.amount, e.culled, e.partyId], ['head', 20000, 8000, 160000, true, 'tr']);
    const birds = await page.evaluate(async () => {
      const { farmData } = await import('./src/core/modules/farms/calc.js');
      return farmData(window.__fb.store.state).cycles.get('c1').birdsAt('2026-10-13');
    });
    assert.equal(birds, 3000 - 3 - 20);

    // ----- الشهر: الإنتاج بالأنواع والفرز والعلف بالأنواع -----
    await go(page, '#/cycle/c1/month/2026-10');
    const month = await screenText(page);
    assert.match(month, /إنتاج عادي/);
    assert.match(month, /الفرز/);
    assert.match(month, /العلف بالأنواع/);

    // ----- البحث والفلترة -----
    await go(page, '#/entries');
    assert.equal(await page.locator('#screen .list .row').count(), 50); // صفحة أولى
    await page.getByRole('button', { name: /عرض المزيد/ }).click();
    assert.ok((await page.locator('#screen .list .row').count()) > 50);
    await page.locator('input.search').fill('نامي');
    await page.waitForTimeout(400);
    assert.equal(await page.locator('#screen .list .row').count(), 2); // الفاتورة + اليومية اللي استهلكته
    await page.locator('input.search').fill('');
    await page.waitForTimeout(400);
    await page.locator('#screen .chip', { hasText: 'مبيعات' }).click();
    assert.equal(await page.locator('#screen .list .row').count(), 1);
    await page.locator('#screen .chip', { hasText: 'الكل' }).first().click();
    await page.getByRole('button', { name: /^فلاتر/ }).click();
    s = sheet(page);
    await pick(page, s, 'الطرف (مورد، تاجر، أو شريك)', 'مورد العلف');
    await s.getByRole('button', { name: 'عرض' }).click();
    await waitClosed(page);
    assert.equal(await page.locator('#screen .list .row').count(), 1);
    assert.match(await screenText(page), /الطرف: مورد العلف/);

    // ----- تعاملات التاجر: الكميات ومتوسط السعر -----
    await go(page, '#/parties');
    assert.match(await screenText(page), /تعامل كاش/);
    await page.locator('.row', { hasText: 'تاجر الفرزة' }).click();
    await page.locator('#screen .chip', { hasText: 'الكميات والأسعار' }).click();
    const deals = await screenText(page);
    assert.match(deals, /بعنا/);
    assert.match(deals, /20 طائر/);
    assert.match(deals, /متوسط 80/);

    // ----- نوع علف جديد من القوائم -----
    await go(page, '#/lists');
    assert.match(await screenText(page), /أنواع العلف/);
    assert.deepEqual(errors, []);
  } finally {
    await t.close();
  }
});
