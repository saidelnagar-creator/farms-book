// سيناريو كامل بالواجهة (محاكاة iPhone): مزرعة ودورتين، حصص، دفعة، مصروف مقسوم بعدد الطيور، بيع آجل لتاجر،
// تحصيل، تسجيل يومي، دخول شريك بطيور، إقفال شهر، تعديل قيد، وتصدير إكسيل. أسماء وأرقام وهمية فقط.
import test from 'node:test';
import assert from 'node:assert/strict';
import { launch, openApp, go, sheet } from './helpers.mjs';

const fieldOf = (scope, label) => scope.locator('.field').filter({ has: scope.page().locator(`label:text-is("${label}")`) }).first();
async function pick(page, scope, label, option) {
  await fieldOf(scope, label).locator('.pick-btn').first().click();
  await page.locator('.sheet').last().locator('.pick-opt', { hasText: option }).first().click();
}
async function chip(scope, text) {
  await scope.locator('.chip', { hasText: text }).first().click();
}
async function newPerson(page, scope, name) {
  await scope.getByRole('button', { name: '+ جديد' }).first().click();
  await page.locator('.dialog input').fill(name);
  await page.locator('.dialog').getByRole('button', { name: 'إضافة' }).click();
}
const waitClosed = (page, n = 0) => page.waitForFunction((k) => document.querySelectorAll('.sheet').length <= k, n);
const state = (page) => page.evaluate(() => window.__fb.store.state.entries.filter((e) => !e.voided).length);
const totals = (page) =>
  page.evaluate(async () => {
    const { dashboard } = await import('./src/core/modules/farms/dashboard.js');
    const d = dashboard(window.__fb.store.state);
    return d.totals;
  });

test('سيناريو المدير الكامل بالواجهة', async () => {
  const t = await launch();
  const { page, errors } = t;
  try {
    await openApp(page, t.url);
    // ----- أول دورة: مزرعة جديدة + دورة + الحصص -----
    await page.getByRole('button', { name: '+ دورة جديدة' }).click();
    let s = sheet(page);
    await s.getByRole('button', { name: '+ مزرعة' }).click();
    const fs = sheet(page);
    await fs.getByLabel('اسم المزرعة').fill('مزرعة الاختبار');
    await fs.getByRole('button', { name: 'حفظ' }).click();
    await waitClosed(page, 1);
    s = sheet(page);
    await s.getByLabel('اسم مميز للدورة').fill('عنبر 1');
    await s.getByLabel('تاريخ البداية').fill('2026-09-01');
    await s.getByLabel('عدد الطيور').fill('4000');
    await s.getByRole('button', { name: 'حفظ' }).click();
    await page.waitForSelector('.sheet .lines');
    s = sheet(page);
    await s.getByLabel('الحصة').first().fill('50');
    await s.getByRole('button', { name: '+ شريك' }).click();
    const line2 = s.locator('.line').nth(1);
    await newPerson(page, line2, 'شريك أ');
    await line2.getByLabel('الحصة').fill('50');
    await s.getByRole('button', { name: 'حفظ الحصص' }).click();
    await waitClosed(page);
    assert.match(await page.locator('#screen').innerText(), /شريك أ/);
    const c1 = await page.evaluate(() => location.hash.split('/')[2]);

    // ----- دورة تانية في نفس المزرعة (أنا 100%) -----
    await go(page, '#/farms');
    await page.locator('.fab').click();
    s = sheet(page);
    await s.getByLabel('اسم مميز للدورة').fill('عنبر 2');
    await s.getByLabel('تاريخ البداية').fill('2026-09-01');
    await s.getByLabel('عدد الطيور').fill('1000');
    await s.getByRole('button', { name: 'حفظ' }).click();
    await page.waitForSelector('.sheet .lines');
    await sheet(page).getByRole('button', { name: 'حفظ الحصص' }).click();
    await waitClosed(page);

    // ----- دفعة شريك -----
    await go(page, `#/cycle/${c1}`);
    await page.getByRole('button', { name: 'دفعة شريك' }).click();
    s = sheet(page);
    await pick(page, s, 'الشريك', 'شريك أ');
    await s.getByLabel('المبلغ', { exact: true }).fill('100000');
    await s.getByLabel('التاريخ').fill('2026-09-02');
    await s.getByRole('button', { name: 'حفظ الدفعة' }).click();
    await waitClosed(page);

    // ----- مصروف علف على عنبر 1 (كمية × سعر) كاش -----
    await page.getByRole('button', { name: 'مصروف' }).click();
    s = sheet(page);
    await s.getByLabel('التاريخ').fill('2026-10-05');
    await s.getByLabel('الكمية (طن)').fill('5');
    await s.getByLabel('سعر الطن').fill('20000');
    assert.equal(await s.getByLabel('الإجمالي').inputValue(), '100000');
    await s.getByRole('button', { name: 'حفظ المصروف' }).click();
    await waitClosed(page);

    // ----- مصروف أدوية على الدورتين بعدد الطيور -----
    await page.getByRole('button', { name: 'مصروف' }).click();
    s = sheet(page);
    await s.getByLabel('التاريخ').fill('2026-10-06');
    await pick(page, s, 'البند', 'أدوية');
    await s.getByLabel('المبلغ').fill('5000');
    await chip(s, 'كذا دورة');
    await s.locator('.lines .check', { hasText: 'عنبر 2' }).locator('input').check();
    await page.waitForTimeout(100);
    assert.match(await s.locator('.target .hint[role=status]').innerText(), /عنبر 1: 4,000.*عنبر 2: 1,000/);
    await s.getByRole('button', { name: 'حفظ المصروف' }).click();
    await waitClosed(page);

    // ----- بيع بيض آجل لتاجر جديد -----
    await page.getByRole('button', { name: 'بيع' }).click();
    s = sheet(page);
    await s.getByLabel('التاريخ').fill('2026-10-20');
    await s.getByLabel('عدد الأطباق').fill('1000');
    await s.getByLabel('سعر الطبق').fill('150');
    await chip(s, 'آجل');
    await newPerson(page, fieldOf(s, 'التاجر'), 'تاجر البيض');
    await s.getByLabel('ميعاد الاستحقاق (اختياري)').fill('2026-11-01');
    await s.getByRole('button', { name: 'حفظ البيع' }).click();
    await waitClosed(page);

    // ----- تحصيل جزء من التاجر -----
    await go(page, '#/parties');
    await page.locator('.row', { hasText: 'تاجر البيض' }).click();
    assert.match(await page.locator('#screen').innerText(), /متأخر/);
    await page.getByRole('button', { name: 'تحصيل منه' }).click();
    s = sheet(page);
    await s.getByLabel('المبلغ').fill('50000');
    await s.getByLabel('التاريخ').fill('2026-11-02');
    await s.getByRole('button', { name: 'حفظ' }).click();
    await waitClosed(page);

    let tt = await totals(page);
    // نقدية: 100000 − 100000 − 5000 + 50000
    assert.equal(tt.cash, 4500000);
    assert.equal(tt.receivables, 10000000);
    assert.equal(tt.net, tt.mine);

    // ----- التسجيل اليومي لكل الدورات -----
    await go(page, '#/');
    await page.getByRole('button', { name: 'إنتاج اليوم' }).click();
    s = sheet(page);
    await s.getByLabel('التاريخ').fill('2026-11-10');
    const rows = s.locator('.lines .line');
    await rows.nth(0).getByLabel('الإنتاج (طبق)').fill('110');
    await rows.nth(0).getByLabel('النافق').fill('3');
    await rows.nth(1).getByLabel('النافق').fill('1');
    await s.getByRole('button', { name: 'حفظ' }).click();
    await waitClosed(page);

    // ----- دخول شريك بطيور: 1000 على 3997 -----
    await go(page, `#/cycle/${c1}/partners`);
    await page.getByRole('button', { name: 'دخول شريك بطيور' }).click();
    s = sheet(page);
    await newPerson(page, fieldOf(s, 'الشريك'), 'شريك ب');
    await s.getByLabel('عدد طيوره').fill('1000');
    await s.getByLabel('التاريخ').fill('2026-11-15');
    await page.waitForTimeout(100);
    assert.match(await s.locator('.card').innerText(), /3,997 ← 4,997/);
    await s.getByRole('button', { name: 'تسجيل الدخول' }).click();
    await waitClosed(page);
    const shares = await page.evaluate((id) => window.__fb.store.state.entries.filter((e) => e.kind === 'shares' && e.cycleId === id).pop().stakes, c1);
    assert.deepEqual(shares.find((x) => x.personId !== 'me' && x.num === 1000), { personId: shares.find((x) => x.num === 1000).personId, num: 1000, den: 4997 });

    // ----- إقفال شهر أكتوبر ثم محاولة إضافة عليه -----
    await go(page, `#/cycle/${c1}/month/2026-10`);
    await page.getByRole('button', { name: 'إقفال الشهر' }).click();
    await page.locator('.dialog').getByRole('button', { name: 'إقفال' }).click();
    await page.waitForSelector('text=🔒 الشهر مقفول بعد التحاسب');
    await go(page, `#/cycle/${c1}`);
    await page.locator('.fab').click();
    await sheet(page).locator('.pick-opt', { hasText: 'مصروف' }).click();
    await page.waitForSelector('.sheet-head h2:text-is("مصروف")');
    s = sheet(page);
    await s.getByLabel('التاريخ').fill('2026-10-25');
    await s.getByLabel('الكمية (طن)').fill('1');
    await s.getByLabel('سعر الطن').fill('20000');
    await s.getByRole('button', { name: 'حفظ المصروف' }).click();
    await page.waitForSelector('.sheet .form-error:not([style*="display: none"])');
    assert.match(await s.locator('.form-error').innerText(), /مقفول/);
    await s.getByRole('button', { name: 'إغلاق' }).click();
    await waitClosed(page);

    // ----- تعديل قيد (المصروف الأول) ⇒ إلغاء + قيد جديد -----
    const before = await state(page);
    const expId = await page.evaluate(() => window.__fb.store.state.entries.find((e) => e.kind === 'expense' && e.category === 'feed').id);
    await page.evaluate(() => window.__fb.store.run((b) => b.dispatch('month.reopen', { scope: `cycle:${b.state.entries.find((e) => e.kind === 'expense').allocs[0].cycleId}`, month: '2026-10', reason: 'اختبار' })));
    await go(page, `#/entry/${expId}`);
    await page.getByRole('button', { name: 'تعديل' }).click();
    s = sheet(page);
    await s.getByLabel('سعر الطن').fill('19000');
    await s.getByRole('button', { name: 'حفظ المصروف' }).click();
    await page.locator('.dialog').getByRole('button', { name: 'حفظ التعديل' }).click();
    await waitClosed(page);
    assert.equal(await state(page), before);
    tt = await totals(page);
    assert.equal(tt.cash, 4500000 + 500000);

    // ----- الشاشات الأساسية بلا أخطاء -----
    for (const h of ['#/', '#/partners', '#/parties', `#/cycle/${c1}/kpis`, `#/cycle/${c1}/months`, '#/feed', '#/prices', '#/backup']) {
      await go(page, h);
      assert.doesNotMatch(await page.locator('#screen').innerText(), /خطأ أثناء عرض/);
    }
    // ----- تصدير إكسيل -----
    await go(page, '#/backup');
    const [dl] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'تصدير إكسيل' }).click()]);
    assert.match(dl.suggestedFilename(), /^farms-book-\d{4}-\d{2}-\d{2}\.xlsx$/);
    assert.deepEqual(errors, []);
  } finally {
    await t.close();
  }
});
