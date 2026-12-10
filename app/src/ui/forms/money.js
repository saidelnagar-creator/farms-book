// نماذج الفلوس: مصروف، بيع، سداد لمورد / تحصيل من تاجر. كل نموذج يقبل قيداً قديماً للتعديل (إلغاء + قيد جديد).
import { h, clear } from '../dom.js';
import { ctx, F } from '../ctx.js';
import { checkbox, chips, dateInput, errorBox, field, moneyInput, openSheet, pickButton, qtyInput, textArea, toast } from '../components.js';
import { commitEntry, saveButton } from '../forms-common.js';
import { entity, listEntities } from '../../core/engine.js';
import { QTY } from '../../core/money.js';
import { PRICE_CHECK, PRODUCTS } from '../../core/modules/farms/config.js';
import { farmData, priceCheck, unitPriceStats } from '../../core/modules/farms/calc.js';
import { splitAmount } from '../../core/modules/farms/shares-math.js';
import { allocEditor, clean, monthField, need, payMethod, personPick, qpa } from './widgets.js';

const cats = () => listEntities(ctx.state, 'category').sort((a, b) => (a.order ?? 50) - (b.order ?? 50));
const grades = () => listEntities(ctx.state, 'grade').sort((a, b) => (a.order ?? 50) - (b.order ?? 50));
export const feedTypes = () => listEntities(ctx.state, 'feedType').sort((a, b) => (a.order ?? 50) - (b.order ?? 50));
// آخر نوع علف اتشرى (اقتراح للفاتورة الجديدة).
function lastFeedType() {
  let last = null;
  for (const e of ctx.state.entries) if (!e.voided && e.kind === 'expense' && e.feedType && (!last || e.date >= last.date)) last = e;
  return last?.feedType || '';
}

// القيد المقسوم على كذا دورة لازم كل سطر فيه كميته: لو التقسيم بالمبلغ، الكمية تتقسم بنسبة المبالغ.
function fillAllocKeys(entry, keys) {
  if (entry.allocs.length < 2) return entry;
  for (const k of keys) {
    if (!entry[k] || entry.allocs.every((a) => Number.isInteger(a[k]))) continue;
    const parts = splitAmount(entry[k], entry.allocs.map((a) => a.amount));
    entry.allocs.forEach((a, i) => (a[k] = parts[i]));
  }
  return entry;
}

async function finish(entry, old, close, msg) {
  await commitEntry(entry, old);
  toast(msg);
  close();
}

// مراجعة سعر الوحدة وقت الشراء: مقارنة بمتوسط آخر شهور وآخر مرة (للمراجعة فقط، لا تمنع الحفظ).
function priceReview(old) {
  const el = h('div', { class: 'price-review', role: 'status', style: { display: 'none' } });
  el.update = ({ category, unitPrice, date, feedType = null }) => {
    clear(el);
    const cat = entity(ctx.state, 'category', category);
    if (!cat?.unit || !unitPrice || !date) return (el.style.display = 'none');
    const st = unitPriceStats(ctx.state, category, date, { excludeId: old?.id, feedType: feedType || null });
    const typeName = feedType ? entity(ctx.state, 'feedType', feedType)?.name : '';
    const ref = st.avg ?? st.last?.price ?? null;
    const chk = priceCheck(unitPrice, ref);
    const pct = (x) => `${x > 0 ? '+' : ''}${F.num(Math.round(x * 1000) / 10)}%`;
    el.className = `price-review ${chk?.warn ? 'warn' : ''}`;
    el.append(h('div', { class: 'big', text: `سعر ال${cat.unit}${typeName ? ` (${typeName})` : ''}: ${F.egp(unitPrice)}` }));
    if (st.avg !== null) el.append(h('div', { text: `متوسط آخر ${F.num(st.months)} شهور: ${F.egp(st.avg)}${chk && st.avg === ref ? ` (${pct(chk.diff)})` : ''}` }));
    if (st.last) el.append(h('div', { text: `آخر مرة (${F.date(st.last.date)}): ${F.egp(st.last.price)}` }));
    if (chk?.warn) el.append(h('div', { class: 'warn-line', text: `⚠️ الفرق أكبر من ${F.num(PRICE_CHECK.warnPct)}% — راجع الكمية والإجمالي` }));
    el.style.display = '';
  };
  return el;
}

// ---------- مصروف ----------
export function expenseForm({ cycleId = null, old = null, category = null } = {}) {
  openSheet(old ? 'تعديل مصروف' : 'مصروف', (body, close) => {
    const err = errorBox();
    const date = dateInput(old?.date);
    let cat = old?.category || category || 'feed';
    const catBtn = pickButton(cats().map((c) => ({ value: c.id, label: c.name, hint: c.unit ? `بالـ${c.unit}` : '' })), cat, { title: 'بند المصروف', label: 'البند', onChange: (v) => ((cat = v), drawQ()) });
    // نوع العلف (لبند العلف): كل نوع بسعره في المراجعة والتقارير.
    let feedType = old ? old.feedType || '' : lastFeedType();
    const ftList = feedTypes();
    const ftBtn = pickButton([{ value: '', label: 'غير محدد' }, ...ftList.map((t) => ({ value: t.id, label: t.name }))], feedType, { title: 'نوع العلف', label: 'نوع العلف', onChange: (v) => ((feedType = v), onChange()) });
    const ftField = field('نوع العلف', ftBtn);
    const qBox = h('div', {});
    const review = priceReview(old);
    let money;
    let alloc;
    const allocBox = h('div', {});
    const onChange = () => {
      alloc?.refresh();
      review.update({ category: cat, unitPrice: money?.unitPrice(), date: date.value, feedType: cat === 'feed' ? feedType : null });
    };
    const drawQ = () => {
      const unit = entity(ctx.state, 'category', cat)?.unit || '';
      ftField.style.display = cat === 'feed' && ftList.length ? '' : 'none';
      const keep = money ? money.amount() : old?.amount ?? null;
      money = qpa({ qty: old?.qty ?? null, price: old?.price ?? null, amount: keep, qtyLabel: unit ? `الكمية (${unit})` : 'الكمية', priceLabel: unit ? `سعر ال${unit}` : 'سعر الوحدة', showQty: !!unit, onChange });
      clear(qBox);
      qBox.append(...money.els, review);
      alloc = allocEditor({ initial: old?.allocs, cycleId, withQty: !!unit, qtyLabel: unit ? `كمية (${unit})` : 'كمية', date: () => date.value, total: () => money.amount(), totalQty: () => money.qtyUnits(), allowPerson: true });
      clear(allocBox);
      allocBox.append(alloc.el);
      onChange();
    };
    drawQ();
    date.addEventListener('change', onChange);
    const pay = payMethod({ partyId: old?.partyId, paid: old?.paid, due: old?.due, amount: old?.amount || 0 }, { who: 'المورد', tag: 'supplier' });
    const month = monthField(date, old?.month);
    const capital = checkbox('رأسمالي (تجهيزات/تأسيس — لا يدخل مصروف الشهر التشغيلي)', !!old?.capital);
    const note = textArea(old?.note || '');
    body.append(
      err,
      field('التاريخ', date),
      field('البند', catBtn),
      ftField,
      qBox,
      allocBox,
      pay.el,
      h('details', { class: 'more-opts' }, h('summary', { text: 'خيارات أكتر' }), month, capital),
      field('ملاحظة', note),
      saveButton(
        'حفظ المصروف',
        async () => {
          const m = money.read();
          const { allocs, qty } = alloc.read();
          if (qty) {
            if (m.qty) need(qty === m.qty, 'مجموع الكميات على الدورات لا يساوي الكمية');
            else m.qty = qty;
          }
          const entry = fillAllocKeys(clean({ kind: 'expense', date: date.value, month: month.read(), category: cat, feedType: cat === 'feed' && feedType ? feedType : undefined, ...m, allocs, ...pay.read(m.amount), capital: capital.input.checked || undefined, note: note.value.trim() }), ['qty']);
          await finish(entry, old, close, 'تم حفظ المصروف');
        },
        err,
      ),
    );
  });
}

// ---------- بيع ----------
export function saleForm({ cycleId = null, old = null, product = null } = {}) {
  openSheet(old ? 'تعديل بيع' : 'بيع', (body, close) => {
    const err = errorBox();
    const date = dateInput(old?.date);
    let prod = old?.product || product || 'eggs';
    const gList = grades();
    let grade = old?.grade || gList[0]?.id;
    const box = h('div', {});
    const allocBox = h('div', {});
    let money;
    let alloc;
    // الطيور: بالكيلو (الوزن × سعر الكيلو، والعدد للمعرفة) أو بالعدد (العدد × سعر الطائر، والوزن اختياري).
    const oldB = old?.product === 'birds' ? old : null;
    let per = oldB?.per === 'head' ? 'head' : 'kg';
    const count = qtyInput(oldB && per === 'kg' ? oldB.qty : null);
    const weightIn = qtyInput(oldB && per === 'head' ? oldB.weight : null);
    const culled = checkbox('فرزة متسجلة في اليومية (العدد اتخصم قبل كده، فمتتخصمش تاني)', !!oldB?.culled);
    const drawProduct = () => {
      clear(box);
      const keepAmount = money ? money.amount() : old?.amount ?? null;
      if (prod === 'eggs') {
        box.append(field('نوع البيض', pickButton(gList.map((g) => ({ value: g.id, label: g.name })), grade, { title: 'نوع البيض', onChange: (v) => (grade = v) })));
        money = qpa({ qty: old?.product === 'eggs' ? old.qty : null, price: old?.product === 'eggs' ? old.price : null, amount: keepAmount, qtyLabel: 'عدد الأطباق', priceLabel: 'سعر الطبق', exactPrice: true, onChange: () => alloc?.refresh() });
      } else if (prod === 'birds') {
        const same = oldB && (oldB.per === 'head' ? 'head' : 'kg') === per;
        box.append(field('طريقة البيع', chips([{ value: 'kg', label: 'بالكيلو' }, { value: 'head', label: 'بالعدد (سعر الطائر)' }], per, (v) => ((per = v), drawProduct()))));
        if (per === 'kg') {
          box.append(field('عدد الطيور', count));
          money = qpa({ qty: same ? oldB.weight : null, price: same ? oldB.price : null, amount: keepAmount, qtyLabel: 'الوزن (كجم)', priceLabel: 'سعر الكيلو', onChange: () => alloc?.refresh() });
        } else money = qpa({ qty: same ? oldB.qty : null, price: same ? oldB.price : null, amount: keepAmount, qtyLabel: 'عدد الطيور', priceLabel: 'سعر الطائر', onChange: () => alloc?.refresh() });
      } else {
        const unit = PRODUCTS[prod].unit;
        money = qpa({ qty: old?.product === prod ? old.qty : null, price: old?.product === prod ? old.price : null, amount: keepAmount, qtyLabel: unit ? `العدد (${unit})` : 'العدد', priceLabel: PRODUCTS[prod].priceLabel, showQty: !!unit, onChange: () => alloc?.refresh() });
      }
      box.append(...money.els);
      if (prod === 'birds') box.append(per === 'head' ? field('الوزن الإجمالي (كجم، اختياري)', weightIn) : null, culled);
      const withQty = prod === 'eggs' || (prod !== 'birds' && !!PRODUCTS[prod].unit);
      alloc = allocEditor({ initial: old?.allocs, cycleId, withQty, qtyLabel: prod === 'eggs' ? 'أطباق' : 'العدد', date: () => date.value, total: () => money.amount(), totalQty: () => (withQty ? money.qtyUnits() : null) });
      clear(allocBox);
      allocBox.append(alloc.el);
    };
    const prodChips = chips(
      Object.entries(PRODUCTS)
        .filter(([k]) => k !== 'opening' || old?.product === 'opening')
        .map(([value, p]) => ({ value, label: p.name })),
      prod,
      (v) => {
        prod = v;
        drawProduct();
      },
    );
    drawProduct();
    const pay = payMethod({ partyId: old?.partyId, paid: old?.paid, due: old?.due, amount: old?.amount || 0 }, { who: 'التاجر', tag: 'customer' });
    const month = monthField(date, old?.month);
    const note = textArea(old?.note || '');
    body.append(
      err,
      field('التاريخ', date),
      h('div', { class: 'field' }, h('label', { text: 'نوع البيع' }), prodChips),
      box,
      allocBox,
      pay.el,
      h('details', { class: 'more-opts' }, h('summary', { text: 'خيارات أكتر' }), month),
      field('ملاحظة', note),
      saveButton(
        'حفظ البيع',
        async () => {
          const m = money.read();
          let extra = {};
          if (prod === 'eggs') extra = { grade };
          if (prod === 'birds') {
            if (per === 'kg') {
              const n = count.units();
              need(count.value.trim() === '' || n !== null, 'عدد الطيور غير صالح');
              extra = { weight: m.qty, qty: n || undefined };
              delete m.qty;
            } else {
              const w = weightIn.units();
              need(weightIn.value.trim() === '' || w !== null, 'الوزن غير صالح');
              extra = { per: 'head', weight: w || undefined };
            }
            if (culled.input.checked) {
              need((extra.qty ?? m.qty) > 0, 'اكتب عدد طيور الفرزة');
              extra.culled = true;
            }
          }
          const { allocs, qty } = alloc.read();
          if (qty) {
            if (m.qty) need(qty === m.qty, prod === 'eggs' ? 'مجموع الأطباق على الدورات لازم يساوي عدد الأطباق' : 'مجموع العدد على الدورات لا يساوي العدد');
            else m.qty = qty;
          }
          const entry = fillAllocKeys(clean({ kind: 'sale', date: date.value, month: month.read(), product: prod, ...m, ...extra, allocs, ...pay.read(m.amount), note: note.value.trim() }), ['qty', 'weight']);
          await finish(entry, old, close, 'تم حفظ البيع');
        },
        err,
      ),
    );
  });
}

// ---------- سداد لمورد / تحصيل من تاجر ----------
export function partyPayForm({ partyId = null, dir = null, old = null } = {}) {
  const data = farmData(ctx.state, ctx.today());
  const P = data.parties.get(old?.partyId || partyId);
  let d = old?.dir || dir || (P && P.ar > P.ap ? 'in' : 'out');
  openSheet(old ? 'تعديل سداد/تحصيل' : 'سداد أو تحصيل آجل', (body, close) => {
    const err = errorBox();
    const date = dateInput(old?.date);
    const who = personPick(old?.partyId || partyId || '', { label: 'المورد / التاجر', onChange: () => showInfo() });
    const amount = moneyInput(old?.amount ?? (P ? (d === 'out' ? P.ap : P.ar) || null : null));
    const note = textArea(old?.note || '');
    const info = h('div', { class: 'hint' });
    const showInfo = () => {
      const q = data.parties.get(who.value);
      info.textContent = q ? `باقي علينا له ${F.egp(q.ap)} · باقي لينا عنده ${F.egp(q.ar)}` : '';
    };
    showInfo();
    body.append(
      err,
      field('النوع', chips([{ value: 'out', label: 'سداد لمورد' }, { value: 'in', label: 'تحصيل من تاجر' }], d, (v) => (d = v))),
      field('المورد / التاجر', who),
      info,
      field('المبلغ', amount, 'يغطي أقدم فاتورة آجلة أولاً'),
      field('التاريخ', date),
      field('ملاحظة', note),
      saveButton(
        'حفظ',
        async () => {
          need(who.value, 'اختر المورد أو التاجر');
          const a = amount.units();
          need(a && a > 0, 'أدخل المبلغ');
          await finish(clean({ kind: 'party.pay', partyId: who.value, dir: d, amount: a, date: date.value, note: note.value.trim() }), old, close, d === 'out' ? 'تم تسجيل السداد' : 'تم تسجيل التحصيل');
        },
        err,
      ),
    );
  });
}

export { QTY };
