// نماذج الشركاء: دفعة (دفع/استلام) مقسومة على الدورات، الحصص من تاريخ، دخول بطيور، خروج، بيع حصة، رصيد افتتاحي.
import { h, clear } from '../dom.js';
import { ctx, F } from '../ctx.js';
import { chips, dateInput, errorBox, field, intInput, moneyInput, openSheet, textArea, textInput, toast } from '../components.js';
import { commitEntry, saveButton } from '../forms-common.js';
import { parseShare, sumShares, formatShare } from '../../core/shares.js';
import { farmData } from '../../core/modules/farms/calc.js';
import { sharesAt } from '../../core/modules/farms/shares-math.js';
import { exitPartnerEntries, joinPartnerEntries, openingEntries, sellStakeEntries, suggestPaymentAllocs } from '../../core/modules/farms/flows.js';
import { ME } from '../../core/modules/common.js';
import { clean, cycleById, cycleLabel, cyclePick, need, personName, personPick } from './widgets.js';
import { pickButton } from '../components.js';

const data = () => farmData(ctx.state, ctx.today());
const stakesNow = (cycleId, date = ctx.today()) => sharesAt(data().cycles.get(cycleId)?.shares || [], date)?.stakes || [];
// الأشخاص اللي ليهم حصص في أي دورة (لاختيار الشريك).
export function partnerIds() {
  const ids = new Set([ME]);
  for (const C of data().cycles.values()) for (const P of C.people.values()) if (P.everStake) ids.add(P.personId);
  return [...ids];
}
const cyclesOf = (personId) => [...data().cycles.values()].filter((C) => C.people.get(personId)?.everStake || personId === ME).map((C) => C.id);
const stakesText = (stakes) => stakes.map((s) => `${personName(s.personId)} ${formatShare(s)}`).join(' · ');

async function saveAll(list, msg, close) {
  await ctx.store.run((b) => b.addEntries(list));
  toast(msg);
  close();
}

// ---------- دفعة شريك ----------
export function paymentForm({ personId = null, cycleId = null, dir = 'in', old = null } = {}) {
  let d = old?.dir || dir;
  openSheet(old ? 'تعديل دفعة' : 'دفعة شريك', (body, close) => {
    const err = errorBox();
    const date = dateInput(old?.date);
    const amount = moneyInput(old?.amount ?? null);
    const note = textArea(old?.note || '');
    const linesBox = h('div', { class: 'lines' });
    let lines = [];
    const who = personPick(old?.personId || personId || '', { ids: partnerIds(), label: 'الشريك', allowNew: false, onChange: () => suggest() });
    const addLine = (cid = '', a = null) => {
      const ids = who.value ? cyclesOf(who.value) : [];
      const pick = pickButton(ids.map((id) => ({ value: id, label: cycleLabel(cycleById(id)), hint: F.egp(data().cycles.get(id)?.people.get(who.value)?.position || 0) })), cid || ids[0] || '', { title: 'الدورة', label: 'الدورة' });
      const am = moneyInput(a);
      const line = { pick, am, el: h('div', { class: 'line grid2' }, field('الدورة', pick), field('المبلغ (فاضي = الباقي)', am)) };
      lines.push(line);
      linesBox.append(line.el);
    };
    const suggest = () => {
      clear(linesBox);
      lines = [];
      if (!who.value) return;
      const a = amount.units();
      const ids = cyclesOf(who.value);
      if (cycleId && ids.includes(cycleId) && !old) return addLine(cycleId, null);
      const sug = a ? suggestPaymentAllocs(ctx.state, who.value, d, a, ctx.today()) : [];
      if (sug.length) for (const s of sug) addLine(s.cycleId, sug.length > 1 ? s.amount : null);
      else addLine(ids[0] || '', null);
    };
    if (old) {
      for (const a of old.allocs) addLine(a.cycleId, old.allocs.length > 1 ? a.amount : null);
    } else suggest();
    amount.addEventListener('change', () => !old && !cycleId && suggest());
    body.append(
      err,
      field('النوع', chips([{ value: 'in', label: 'الشريك دفع لي' }, { value: 'out', label: 'سلّمت الشريك' }], d, (v) => ((d = v), !old && suggest()))),
      field('الشريك', who),
      field('المبلغ', amount),
      field('التاريخ', date),
      h('div', { class: 'field' }, h('label', { text: 'على أنهي دورة' }), linesBox, h('div', { class: 'btn-row' }, h('button', { type: 'button', class: 'btn small', text: '+ دورة', onclick: () => addLine() }), h('button', { type: 'button', class: 'btn small', text: 'تقسيم مقترح', onclick: () => suggest() })), h('div', { class: 'hint', text: d === 'out' ? 'المقترح: من الدورات اللي رصيده فيها موجب، الأكبر أولاً.' : 'المقترح: للدورات اللي عليه فيها فلوس أولاً، والباقي لأحدث دورة.' })),
      field('ملاحظة', note),
      saveButton(
        'حفظ الدفعة',
        async () => {
          need(who.value, 'اختر الشريك');
          const a = amount.units();
          need(a && a > 0, 'أدخل المبلغ');
          need(lines.length, 'اختر الدورة');
          const given = lines.map((l) => l.am.units());
          const fixed = given.reduce((s, g) => s + (g || 0), 0);
          const blanks = given.filter((g) => g === null).length;
          need(blanks <= 1, 'سيب مبلغ دورة واحدة بس فاضي (بياخد الباقي)');
          const allocs = lines.map((l, i) => ({ cycleId: l.pick.value, amount: given[i] ?? a - fixed }));
          need(allocs.every((x) => x.cycleId && x.amount >= 0), 'المبالغ أكبر من إجمالي الدفعة');
          need(allocs.reduce((s, x) => s + x.amount, 0) === a, `مجموع الدورات لا يساوي المبلغ (${F.money(a)})`);
          const merged = [...allocs.reduce((m, x) => m.set(x.cycleId, (m.get(x.cycleId) || 0) + x.amount), new Map())].map(([cycleId, amount]) => ({ cycleId, amount })).filter((x) => x.amount > 0);
          await commitEntry(clean({ kind: 'payment', personId: who.value, dir: d, amount: a, date: date.value, allocs: merged, note: note.value.trim() }), old);
          toast('تم حفظ الدفعة');
          close();
        },
        err,
      ),
    );
  });
}

// ---------- حصص الشركاء من تاريخ ----------
export function sharesForm(cycleId, { base = null, fromDate = null } = {}) {
  const c = cycleById(cycleId);
  const prev = base || stakesNow(cycleId);
  openSheet('حصص الشركاء', (body, close) => {
    const err = errorBox();
    const from = dateInput(fromDate || (prev.length ? ctx.today() : c.startDate));
    const rowsBox = h('div', { class: 'lines' });
    const total = h('div', { class: 'line-summary' });
    const rows = [];
    const recalc = () => {
      const parsed = rows.map((r) => parseShare(r.share.value)).filter(Boolean);
      const t = parsed.length ? sumShares(parsed) : { num: 0, den: 1 };
      const ok = t.num === t.den;
      total.textContent = `المجموع: ${F.num(Math.round((t.num * 10000) / t.den) / 100)}%${ok ? ' ✓' : ' — لازم 100%'}`;
      total.className = `line-summary ${ok ? 'pos' : 'neg'}`;
    };
    const addRow = (st = null) => {
      const person = personPick(st?.personId || '', { label: 'الشريك' });
      const share = textInput(st ? formatShareInput(st) : '', '50 أو 1/3');
      share.inputMode = 'decimal';
      share.addEventListener('input', recalc);
      const r = { person, share, el: null };
      r.el = h('div', { class: 'line' }, h('div', { class: 'grid2' }, field('الشريك', person), field('الحصة', share)), h('button', { type: 'button', class: 'link', text: 'حذف', onclick: () => (rows.splice(rows.indexOf(r), 1), r.el.remove(), recalc()) }));
      rows.push(r);
      rowsBox.append(r.el);
      recalc();
    };
    (prev.length ? prev : [{ personId: ME, num: 1, den: 1 }]).forEach(addRow);
    body.append(
      err,
      h('p', { class: 'muted small', text: `${c.name}: كل حصة نسبة من الدورة كلها (اكتب 50 أو 1/3). النسب الجديدة تسري من التاريخ المختار بالظبط: اللي قبله بالنسب القديمة.` }),
      field('تسري من', from),
      rowsBox,
      h('button', { type: 'button', class: 'btn small', text: '+ شريك', onclick: () => addRow() }),
      total,
      saveButton(
        'حفظ الحصص',
        async () => {
          const stakes = rows.map((r) => {
            need(r.person.value, 'اختر كل الشركاء');
            const s = parseShare(r.share.value);
            need(s, `حصة ${personName(r.person.value)} غير صالحة`);
            return { personId: r.person.value, num: s.num, den: s.den };
          });
          await ctx.store.run((b) => b.addEntry({ kind: 'shares', cycleId, date: from.value, from: from.value, stakes }));
          toast('تم حفظ الحصص');
          close();
        },
        err,
      ),
    );
  });
}
const formatShareInput = (s) => (s.den <= 12 && s.num !== s.den ? `${s.num}/${s.den}` : String(Math.round((s.num * 1000000) / s.den) / 10000));

// ---------- دخول شريك بطيور ----------
export function joinForm(cycleId) {
  const c = cycleById(cycleId);
  openSheet('دخول شريك بطيور', (body, close) => {
    const err = errorBox();
    const date = dateInput();
    const who = personPick('', { label: 'الشريك الداخل', onChange: () => update() });
    const birds = intInput('');
    let mode = 'inkind';
    const cost = moneyInput(null);
    const paid = moneyInput(null);
    const preview = h('div', { class: 'card' });
    const cashBox = h('div', {});
    const drawCash = () => {
      clear(cashBox);
      if (mode === 'cash') cashBox.append(field('تمن الطيور (على حسابه)', cost), field('دفع كام دلوقتي', paid, 'اختياري — ممكن يدفع بعدين من «دفعة شريك»'));
    };
    const update = () => {
      clear(preview);
      const n = birds.int();
      if (!who.value || !n || Number.isNaN(n)) return preview.append(h('div', { class: 'muted small', text: 'اختر الشريك واكتب عدد طيوره علشان تشوف النسب الجديدة.' }));
      try {
        const r = joinPartnerEntries(ctx.state, { cycleId, personId: who.value, date: date.value, birds: n, mode });
        preview.append(h('div', { text: `الطيور: ${F.num(r.before)} ← ${F.num(r.after)}` }), h('div', { text: `النسب من ${F.date(date.value)}: ${stakesText(r.stakes)}` }));
      } catch (e) {
        preview.append(h('div', { class: 'neg', text: e.message }));
      }
    };
    birds.addEventListener('input', update);
    date.addEventListener('change', update);
    body.append(
      err,
      h('p', { class: 'muted small', text: `${c.name}: نسبة الداخل = طيوره ÷ إجمالي الطيور بعد دخوله، وباقي الشركاء نسبهم تصغر بنفس النسبة. يشارك في المصاريف والدخل من يوم دخوله بس.` }),
      field('الشريك', who),
      field('عدد طيوره', birds),
      field('التاريخ', date),
      field('الطيور دي', chips([{ value: 'inkind', label: 'طيوره هو (جابها)' }, { value: 'cash', label: 'اشتريناها على حسابه' }], mode, (v) => ((mode = v), drawCash(), update()))),
      cashBox,
      preview,
      saveButton(
        'تسجيل الدخول',
        async () => {
          need(who.value, 'اختر الشريك');
          const n = birds.int();
          need(n && n > 0, 'اكتب عدد الطيور');
          const r = joinPartnerEntries(ctx.state, { cycleId, personId: who.value, date: date.value, birds: n, mode, cost: cost.units() || 0, paid: paid.units() || 0 });
          await saveAll(r.entries, 'تم تسجيل دخول الشريك', close);
        },
        err,
      ),
    );
    drawCash();
    update();
  });
}

// ---------- خروج شريك ----------
export function exitForm(cycleId) {
  const stakes = stakesNow(cycleId);
  openSheet('خروج شريك', (body, close) => {
    const err = errorBox();
    const date = dateInput();
    const who = personPick('', { ids: stakes.map((s) => s.personId), label: 'الشريك الخارج', allowNew: false, onChange: () => ((settle.value = ''), update()) });
    const settle = moneyInput(null);
    const preview = h('div', { class: 'card' });
    const update = () => {
      clear(preview);
      if (!who.value) return;
      try {
        const r = exitPartnerEntries(ctx.state, { cycleId, personId: who.value, date: date.value });
        if (settle.value.trim() === '') settle.setUnits(r.position);
        preview.append(h('div', { text: `رصيده دلوقتي: ${F.egp(r.position)} ${r.position >= 0 ? '(له)' : '(عليه)'}` }), h('div', { text: `النسب بعد خروجه: ${stakesText(r.stakes)}` }));
      } catch (e) {
        preview.append(h('div', { class: 'neg', text: e.message }));
      }
    };
    body.append(
      err,
      h('p', { class: 'muted small', text: 'حصته تتوزع على الباقيين بنسبهم من التاريخ ده. مبلغ التصفية: موجب = تسلّمه، سالب = يدفعه. سيبه صفر لو التصفية بعدين.' }),
      field('الشريك', who),
      field('التاريخ', date),
      field('مبلغ التصفية', settle),
      preview,
      saveButton(
        'تسجيل الخروج',
        async () => {
          need(who.value, 'اختر الشريك');
          const v = settle.units();
          const r = exitPartnerEntries(ctx.state, { cycleId, personId: who.value, date: date.value, settle: v ?? 0 });
          await saveAll(r.entries, 'تم تسجيل خروج الشريك', close);
        },
        err,
      ),
    );
    update();
  });
}

// ---------- بيع حصة ----------
export function sellForm(cycleId) {
  const stakes = stakesNow(cycleId);
  openSheet('بيع حصة لشريك', (body, close) => {
    const err = errorBox();
    const date = dateInput();
    const from = personPick('', { ids: stakes.map((s) => s.personId), label: 'البائع', allowNew: false, onChange: () => ((move.value = ''), update()) });
    const to = personPick('', { label: 'المشتري', onChange: () => update() });
    const part = textInput('100', '100 = حصته كلها، 50 = نصها، أو 1/3');
    part.inputMode = 'decimal';
    const move = moneyInput(null);
    const preview = h('div', { class: 'card' });
    const update = () => {
      clear(preview);
      const p = parseShare(part.value);
      if (!from.value || !to.value || !p) return;
      try {
        const r = sellStakeEntries(ctx.state, { cycleId, fromId: from.value, toId: to.value, date: date.value, part: p });
        if (move.value.trim() === '') move.setUnits(r.suggested);
        preview.append(h('div', { text: `النسب الجديدة: ${stakesText(r.stakes)}` }), h('div', { class: 'muted small', text: `الرصيد المقترح نقله = ${F.egp(r.suggested)} (نفس الجزء من رصيد البائع)` }));
      } catch (e) {
        preview.append(h('div', { class: 'neg', text: e.message }));
      }
    };
    part.addEventListener('input', () => ((move.value = ''), update()));
    body.append(
      err,
      h('p', { class: 'muted small', text: 'التمن اللي بيدفعه المشتري للبائع بينهم بره الدفتر. الدفتر بينقل الحصة ورصيدها (رأس المال اللي فيها) من البائع للمشتري.' }),
      field('البائع', from),
      field('المشتري', to),
      field('الجزء المباع من حصته', part),
      field('التاريخ', date),
      field('الرصيد المنقول للمشتري', move),
      preview,
      saveButton(
        'تسجيل البيع',
        async () => {
          need(from.value && to.value, 'اختر البائع والمشتري');
          const p = parseShare(part.value);
          need(p, 'الجزء المباع غير صالح');
          const r = sellStakeEntries(ctx.state, { cycleId, fromId: from.value, toId: to.value, date: date.value, part: p, move: move.units() ?? 0 });
          await saveAll(r.entries, 'تم تسجيل بيع الحصة', close);
        },
        err,
      ),
    );
    update();
  });
}

// ---------- رصيد افتتاحي (دورة شغالة من الدفتر الورقي) ----------
export function openingForm(cycleId) {
  const c = cycleById(cycleId);
  const stakes = stakesNow(cycleId);
  openSheet('بداية من الدفتر', (body, close) => {
    const err = errorBox();
    const date = dateInput();
    const expenses = moneyInput(null);
    const sales = moneyInput(null);
    const birds = intInput('');
    const rows = stakes.map((s) => ({ personId: s.personId, paid: moneyInput(null), received: moneyInput(null) }));
    body.append(
      err,
      h('p', { class: 'muted small', text: `${c.name}: لو الدورة شغالة من قبل التطبيق، اكتب الإجماليات من الدفتر لحد تاريخ البداية في التطبيق. المصروفات والمبيعات السابقة تدخل «رأسمالي» فمتدخلش ربح الشهر، وتتوزع بالحصص الحالية. بعدها سجّل كل جديد عادي.` }),
      field('من تاريخ', date),
      h('div', { class: 'grid2' }, field('إجمالي المصروفات لحد دلوقتي', expenses), field('إجمالي المبيعات لحد دلوقتي', sales)),
      field('عدد الطيور الحالي', birds),
      ...rows.map((r) => h('div', { class: 'line' }, h('div', { class: 'title', text: personName(r.personId) }), h('div', { class: 'grid2' }, field('دفع إجمالي', r.paid), field('استلم إجمالي', r.received)))),
      saveButton(
        'حفظ البداية',
        async () => {
          const b = birds.int();
          need(b === null || !Number.isNaN(b), 'عدد الطيور غير صالح');
          const list = openingEntries(ctx.state, { cycleId, date: date.value, expenses: expenses.units() || 0, sales: sales.units() || 0, partners: rows.map((r) => ({ personId: r.personId, paid: r.paid.units() || 0, received: r.received.units() || 0 })), birds: b });
          need(list.length, 'اكتب أي رقم');
          await saveAll(list, 'تم حفظ بداية الدورة', close);
        },
        err,
      ),
    );
  });
}

export { cyclePick };
