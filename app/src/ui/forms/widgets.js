// عناصر نماذج مشتركة: اختيار دورة، اختيار شخص (مع إضافة سريعة)، التقسيم على الدورات، طريقة الدفع، شهر الحساب،
// والكمية × السعر = الإجمالي. على iPhone: الاختيار بأزرار ونوافذ (pickButton) لا <select>.
import { h, clear } from '../dom.js';
import { ctx, F } from '../ctx.js';
import { checkbox, chips, confirmDialog, dateInput, field, moneyInput, monthSelect, pickButton, qtyInput } from '../components.js';
import { entity, listEntities } from '../../core/engine.js';
import { lineAmount, mulDiv, QTY } from '../../core/money.js';
import { ValidationError, cmp, ymOf } from '../../core/util.js';
import { allocsByBirds, fillRemainder } from '../../core/modules/farms/flows.js';
import { splitAmount } from '../../core/modules/farms/shares-math.js';
import { farmData } from '../../core/modules/farms/calc.js';
import { collator } from '../widgets.js';

export const need = (cond, msg) => {
  if (!cond) throw new ValidationError(msg);
};
export const clean = (o) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined && v !== null && v !== ''));
const ui = new Map();
export const remember = (key, v) => (v === undefined ? ui.get(key) : ui.set(key, v));

export const farmOf = (c) => entity(ctx.state, 'farm', c?.farmId);
export const cycleLabel = (c) => (c ? [farmOf(c)?.name, c.name].filter(Boolean).join(' — ') : '؟');
export const cycleById = (id) => entity(ctx.state, 'cycle', id);
export function activeCycles({ include = [] } = {}) {
  return listEntities(ctx.state, 'cycle', { archived: true })
    .filter((c) => ((c.status || 'active') === 'active' && !c.archived) || include.includes(c.id))
    .sort((a, b) => collator.compare(farmOf(a)?.name || '', farmOf(b)?.name || '') || collator.compare(a.name, b.name));
}

// اختيار دورة بزر (نافذة قائمة).
export function cyclePick(value, { onChange = null, include = [], label = 'الدورة', kinds = null } = {}) {
  const opts = activeCycles({ include: [value, ...include].filter(Boolean) })
    .filter((c) => !kinds || kinds.includes(c.kind || 'layer') || c.id === value)
    .map((c) => ({ value: c.id, label: cycleLabel(c), hint: `${F.num(farmData(ctx.state, ctx.today()).cycles.get(c.id)?.birdsNow ?? 0)} طائر` }));
  if (!opts.length) opts.push({ value: '', label: 'لا توجد دورات شغالة — أضف دورة أولاً' });
  return pickButton(opts, value || remember('lastCycle') || opts[0].value, { title: `اختر ${label}`, label, onChange });
}

const people = () => listEntities(ctx.state, 'person').sort((a, b) => (a.id === 'me' ? -1 : b.id === 'me' ? 1 : collator.compare(a.name, b.name)));
export const personName = (id) => entity(ctx.state, 'person', id)?.name || '؟';

// اختيار شخص بزر + «جديد». ids: تقييد القائمة. tag: علامة تُضاف للشخص الجديد (supplier/customer).
export function personPick(value, { ids = null, placeholder = 'اختر…', allowNew = true, label = 'الشخص', tag = null, onChange = null, exclude = [] } = {}) {
  const wrap = h('div', { class: 'picker' });
  let btn;
  const build = (v) => {
    // الموردين/التجار (حسب tag) أولاً في نماذج الشراء والبيع.
    const opts = people()
      .filter((p) => (!ids || ids.includes(p.id)) && !exclude.includes(p.id))
      .sort((a, b) => (tag ? (b[tag] ? 1 : 0) - (a[tag] ? 1 : 0) : 0))
      .map((p) => ({ value: p.id, label: p.name, hint: [tag && p[tag] ? (tag === 'supplier' ? 'مورد' : 'تاجر') : '', p.phone || ''].filter(Boolean).join(' · ') }));
    const all = [{ value: '', label: placeholder }, ...opts];
    const next = pickButton(all, v || '', { title: label, label, onChange: (x) => onChange?.(x) });
    if (btn) btn.replaceWith(next);
    else wrap.append(next);
    btn = next;
  };
  build(value);
  if (allowNew)
    wrap.append(
      h('button', {
        type: 'button',
        class: 'btn small',
        text: '+ جديد',
        onclick: async () => {
          const name = await confirmDialog({ title: `${label} جديد`, okText: 'إضافة', input: { label: 'الاسم', required: true } });
          if (!name || name === true) return;
          const { result } = await ctx.store.run((b) => b.upsert('person', clean({ name: String(name).trim(), [tag || 'x']: tag ? true : undefined })));
          if (ids) ids.push(result.id);
          build(result.id);
          onChange?.(result.id);
        },
      }),
    );
  Object.defineProperty(wrap, 'value', { get: () => btn.value, set: (v) => (btn.value = v) });
  return wrap;
}

// شهر الحساب: يتبع التاريخ تلقائياً إلا لو المستخدم غيّره.
export function monthField(dateEl, month = null) {
  const sel = monthSelect(month || ymOf(dateEl.value || ctx.today()));
  let touched = !!month && month !== ymOf(dateEl.value || ctx.today());
  sel.addEventListener('change', () => (touched = true));
  dateEl.addEventListener('change', () => {
    if (!touched && dateEl.value) sel.value = ymOf(dateEl.value);
  });
  const el = field('على حساب شهر', sel, 'يتغير لو القيد يخص شهراً غير شهر التاريخ (فاتورة متأخرة مثلاً)');
  el.read = () => (sel.value && dateEl.value && sel.value !== ymOf(dateEl.value) ? sel.value : undefined);
  return el;
}

// كمية × سعر = إجمالي: اكتب أي اتنين والتالت يتحسب. لو الأساس الإجمالي، السعر يُشتق ولا يُخزَّن.
export function qpa({ qty = null, price = null, amount = null, qtyLabel = 'الكمية', priceLabel = 'سعر الوحدة', showQty = true, onChange = null, exactPrice = false }) {
  const q = qtyInput(qty);
  const p = moneyInput(price);
  const a = moneyInput(amount);
  let mode = !price && qty && amount ? 'total' : 'price';
  let autoA = false;
  let autoP = false;
  const hint = h('div', { class: 'hint' });
  const recalc = () => {
    const qu = q.units();
    a.classList.remove('auto');
    p.classList.remove('auto');
    if (mode === 'price') {
      const pu = p.units();
      autoP = false;
      if (qu && pu) {
        a.setUnits(lineAmount(qu, pu));
        a.classList.add('auto');
        autoA = true;
      } else if (autoA) {
        a.value = '';
        autoA = false;
      }
    } else {
      const au = a.units();
      autoA = false;
      if (qu && au) {
        p.setUnits(mulDiv(au, QTY, qu));
        p.classList.add('auto');
        autoP = true;
      } else if (autoP) {
        p.value = '';
        autoP = false;
      }
    }
    hint.textContent = !showQty ? '' : mode === 'total' && qu && a.units() ? `${priceLabel} محسوب = الإجمالي ÷ الكمية` : qu && p.units() ? 'الإجمالي = الكمية × السعر' : 'اكتب أي اتنين من الكمية والسعر والإجمالي، والتالت يتحسب لوحده';
    onChange?.();
  };
  q.addEventListener('input', recalc);
  p.addEventListener('input', () => {
    if (p.value.trim()) mode = 'price';
    recalc();
  });
  a.addEventListener('input', () => {
    if (a.value.trim()) mode = 'total';
    recalc();
  });
  recalc();
  const els = showQty ? [h('div', { class: 'grid2' }, field(qtyLabel, q), field(priceLabel, p)), field('الإجمالي', a), hint] : [field('المبلغ', a)];
  return {
    els,
    q,
    amount: () => (mode === 'price' && q.units() && p.units() ? lineAmount(q.units(), p.units()) : a.units()),
    qtyUnits: () => (showQty ? q.units() : null),
    unitPrice: () => {
      const qu = q.units();
      if (!qu) return null;
      return mode === 'price' ? p.units() || null : a.units() ? mulDiv(a.units(), QTY, qu) : null;
    },
    read() {
      const qu = showQty ? q.units() : null;
      const pu = p.units();
      const au = a.units();
      if (showQty) {
        need(q.value.trim() === '' || qu !== null, 'الكمية غير صالحة');
        need(p.value.trim() === '' || autoP || pu !== null, 'السعر غير صالح');
      }
      need(a.value.trim() === '' || autoA || au !== null, 'المبلغ غير صالح');
      if (!showQty) {
        need(au && au > 0, 'أدخل المبلغ');
        return { amount: au };
      }
      if (mode === 'price' && qu && pu) return { qty: qu, price: pu, amount: lineAmount(qu, pu) };
      if (exactPrice) {
        need(qu && au, 'أدخل العدد والسعر');
        const price = mulDiv(au, QTY, qu);
        need(price > 0 && lineAmount(qu, price) === au, 'اكتب السعر (الإجمالي مش بيتقسم على العدد بالظبط)');
        return { qty: qu, price, amount: au };
      }
      need(au && au > 0, 'أدخل المبلغ (أو الكمية والسعر)');
      return { qty: qu || undefined, amount: au };
    },
  };
}

// طريقة الدفع: كاش / آجل / جزء كاش والباقي آجل — مع المورد/التاجر وميعاد الاستحقاق.
export function payMethod({ partyId = null, paid = null, due = null, amount = 0 } = {}, { who = 'المورد', tag = 'supplier' } = {}) {
  // كاش (مع اسم المورد/التاجر اختيارياً للمتابعة والتقارير)، أو آجل، أو جزء كاش والباقي آجل.
  let mode = !partyId || (paid !== null && paid >= amount) ? 'cash' : paid === 0 || paid === null ? 'credit' : 'part';
  const party = personPick(partyId || '', { label: who, placeholder: `اختر ${who}`, tag });
  const paidIn = moneyInput(paid && mode === 'part' ? paid : null);
  const dueIn = h('input', { type: 'date', value: due || '' });
  const box = h('div', {});
  const draw = () => {
    clear(box);
    if (mode === 'cash') {
      box.append(field(`${who} (اختياري)`, party, 'لمتابعة الكميات والأسعار مع كل طرف'));
      return;
    }
    box.append(field(who, party));
    if (mode === 'part') box.append(field('المدفوع كاش وقتها', paidIn, 'والباقي آجل'));
    box.append(field('ميعاد الاستحقاق (اختياري)', dueIn, 'للتذكير قبل الميعاد'));
  };
  const modes = chips(
    [
      { value: 'cash', label: 'كاش' },
      { value: 'credit', label: 'آجل' },
      { value: 'part', label: 'جزء كاش' },
    ],
    mode,
    (v) => {
      mode = v;
      draw();
    },
  );
  draw();
  return {
    el: h('div', { class: 'field' }, h('label', { text: 'الدفع' }), modes, box),
    read(total) {
      if (mode === 'cash') return party.value ? { partyId: party.value, paid: total } : {};
      need(party.value, `اختر ${who}`);
      let p = 0;
      if (mode === 'part') {
        p = paidIn.units();
        need(p !== null && p >= 0 && p <= total, 'المدفوع كاش لازم يكون بين صفر والإجمالي');
      }
      return { partyId: party.value, paid: p, ...(dueIn.value ? { due: dueIn.value } : {}) };
    },
  };
}

// التقسيم على الدورات: دورة واحدة، أو كذا دورة (بعدد الطيور / بالكمية / مبالغ يدوية)، أو تربية مشتركة.
// يعيد read() ⇒ { allocs, qty? } (qty = مجموع كميات الدورات لو التقسيم بالكمية).
export function allocEditor({ initial = null, cycleId = null, withQty = false, qtyLabel = 'الكمية', date, total, totalQty = () => null, allowPerson = false } = {}) {
  const init = initial?.length ? initial : null;
  const batches = listEntities(ctx.state, 'batch');
  let mode = init && init.length > 1 ? 'many' : 'one';
  let method = init && init.length > 1 ? (init.every((a) => a.qty) && withQty ? 'qty' : 'manual') : 'birds';
  const firstId = init?.[0]?.cycleId || cycleId;
  const one = cyclePick(firstId, { include: init ? init.map((a) => a.cycleId) : [] });
  const chargeChk = checkbox('على حساب شريك معيّن (مش بالحصص)', !!init?.[0]?.personId);
  const chargeWho = personPick(init?.[0]?.personId || '', { label: 'الشريك', allowNew: true });
  const chargeBox = h('div', {});
  const drawCharge = () => {
    clear(chargeBox);
    if (allowPerson) chargeBox.append(chargeChk, chargeChk.input.checked ? field('الشريك اللي عليه المبلغ كله', chargeWho) : null);
  };
  chargeChk.input.addEventListener('change', drawCharge);
  const picked = new Set(init && init.length > 1 ? init.map((a) => a.cycleId) : []);
  const inputs = new Map(); // cycleId → {qty, amount}
  for (const a of init || []) inputs.set(a.cycleId, { qty: qtyInput(a.qty ?? null), amount: moneyInput(a.amount) });
  const getIn = (id) => {
    if (!inputs.has(id)) inputs.set(id, { qty: qtyInput(null), amount: moneyInput(null) });
    return inputs.get(id);
  };
  let batchId = batches[0]?.id || '';
  const preview = h('div', { class: 'hint', role: 'status' });
  const body = h('div', {});
  const listBox = h('div', {});

  const computeMany = () => {
    const ids = [...picked];
    need(ids.length >= 2, 'اختر دورتين على الأقل (أو اختر «دورة واحدة»)');
    const amount = total();
    need(amount && amount > 0, 'أدخل المبلغ أولاً');
    const tq = totalQty();
    if (method === 'birds') return { allocs: allocsByBirds(ctx.state, ids, date(), amount, tq).map(({ birds, ...a }) => a) };
    if (method === 'qty') {
      const rows = ids.map((id) => ({ cycleId: id, qty: getIn(id).qty.units() }));
      need(rows.every((r) => r.qty !== null && r.qty >= 0), `أدخل ${qtyLabel} لكل دورة`);
      const sumQ = rows.reduce((s, r) => s + r.qty, 0);
      need(sumQ > 0, `أدخل ${qtyLabel} لكل دورة`);
      const amounts = splitAmount(amount, rows.map((r) => r.qty));
      return { allocs: rows.map((r, i) => ({ cycleId: r.cycleId, amount: amounts[i], qty: r.qty })), qty: sumQ };
    }
    const given = ids.map((id) => getIn(id).amount.units());
    need(given.every((g) => g === null || g >= 0), 'مبلغ غير صالح');
    const filled = fillRemainder(amount, given);
    need(filled.every((v) => v >= 0) && filled.reduce((a, b) => a + b, 0) === amount, `المبالغ أكبر من الإجمالي (${F.money(amount)})`);
    const allocs = ids.map((id, i) => ({ cycleId: id, amount: filled[i] }));
    if (tq) {
      const qs = splitAmount(tq, filled);
      allocs.forEach((a, i) => (a.qty = qs[i]));
    }
    return { allocs };
  };
  const updatePreview = () => {
    if (mode === 'one') return (preview.textContent = '');
    try {
      const { allocs } = mode === 'batch' ? batchAllocs() : computeMany();
      preview.textContent = allocs.map((a) => `${cycleById(a.cycleId)?.name}: ${F.money(a.amount)}${a.qty ? ` (${F.qty(a.qty)})` : ''}`).join(' · ');
    } catch (e) {
      preview.textContent = e.message;
    }
  };
  const batchAllocs = () => {
    const b = entity(ctx.state, 'batch', batchId);
    need(b, 'اختر التربية المشتركة');
    const amount = total();
    need(amount && amount > 0, 'أدخل المبلغ أولاً');
    return { allocs: allocsByBirds(ctx.state, b.cycleIds, date(), amount, totalQty()).map(({ birds, ...a }) => a) };
  };
  const drawList = () => {
    clear(listBox);
    const methods = [{ value: 'birds', label: 'بعدد الطيور' }, ...(withQty ? [{ value: 'qty', label: `بال${qtyLabel}` }] : []), { value: 'manual', label: 'مبالغ يدوية' }];
    listBox.append(
      chips(methods, method, (v) => {
        method = v;
        drawList();
      }),
    );
    const rows = h('div', { class: 'lines' });
    for (const c of activeCycles({ include: [...picked] })) {
      const on = picked.has(c.id);
      const chk = checkbox(cycleLabel(c), on);
      chk.input.addEventListener('change', () => {
        if (chk.input.checked) picked.add(c.id);
        else picked.delete(c.id);
        drawList();
      });
      const line = h('div', { class: 'line' }, chk);
      if (on && method === 'qty') line.append(field(qtyLabel, getIn(c.id).qty));
      if (on && method === 'manual') line.append(field('المبلغ (فاضي = الباقي)', getIn(c.id).amount));
      rows.append(line);
    }
    rows.addEventListener('input', updatePreview);
    listBox.append(rows, preview);
    updatePreview();
  };
  const draw = () => {
    clear(body);
    if (mode === 'one') body.append(one, chargeBox);
    else if (mode === 'many') {
      if (!picked.size && one.value) picked.add(one.value);
      body.append(listBox);
      drawList();
    } else {
      body.append(pickButton(batches.map((b) => ({ value: b.id, label: b.name, hint: b.cycleIds.map((id) => cycleById(id)?.name).join(' + ') })), batchId, { title: 'التربية المشتركة', onChange: (v) => ((batchId = v), updatePreview()) }), h('div', { class: 'hint', text: 'يتقسم على دوراتها بعدد طيور كل دورة في تاريخ القيد.' }), preview);
      updatePreview();
    }
  };
  const modeChips = chips([{ value: 'one', label: 'دورة واحدة' }, { value: 'many', label: 'كذا دورة' }, ...(batches.length ? [{ value: 'batch', label: 'تربية مشتركة' }] : [])], mode, (v) => {
    mode = v;
    draw();
  });
  drawCharge();
  draw();
  return {
    el: h('div', { class: 'field target' }, h('label', { text: 'على أنهي دورة' }), modeChips, body),
    refresh: updatePreview,
    read() {
      if (mode === 'one') {
        need(one.value, 'اختر الدورة');
        remember('lastCycle', one.value);
        const amount = total();
        const a = { cycleId: one.value, amount };
        if (allowPerson && chargeChk.input.checked) {
          need(chargeWho.value, 'اختر الشريك اللي عليه المبلغ');
          a.personId = chargeWho.value;
        }
        return { allocs: [a] };
      }
      return mode === 'batch' ? batchAllocs() : computeMany();
    },
  };
}

export { dateInput, cmp };
