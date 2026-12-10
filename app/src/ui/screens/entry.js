// تفاصيل أي قيد: البيانات، التقسيم على الدورات، الآجل، سجل التعديل/الإلغاء، وأزرار التعديل والإلغاء.
import { h } from '../dom.js';
import { ctx, F } from '../ctx.js';
import { badge, checkbox, chips, empty, field, kv, list, openSheet, pickButton, row, sectionTitle, stat } from '../components.js';
import { describeEntry, entity, listEntities } from '../../core/engine.js';
import { PRODUCTS } from '../../core/modules/farms/config.js';
import { searchEntries, warmSearch } from '../../core/modules/farms/reports.js';
import { addDays, addMonths, ymOf } from '../../core/util.js';
import { farmData } from '../../core/modules/farms/calc.js';
import { formatShare } from '../../core/shares.js';
import { voidEntryFlow } from '../forms-common.js';
import { collator, entryList, entryRow, ui } from '../widgets.js';
import { expenseForm, partyPayForm, saleForm } from '../forms/money.js';
import { paymentForm } from '../forms/partners.js';
import { countForm, flockForm, logForm } from '../forms/farm.js';
import { cycleById, cycleLabel, personName } from '../forms/widgets.js';

const EDIT = {
  expense: (e) => expenseForm({ old: e }),
  sale: (e) => saleForm({ old: e }),
  payment: (e) => paymentForm({ old: e }),
  'party.pay': (e) => partyPayForm({ old: e }),
  log: (e) => logForm(e),
  count: (e) => countForm({ old: e }),
  flock: (e) => flockForm({ old: e }),
};

export function entryScreen({ id }) {
  const e = ctx.state.entryById.get(id);
  if (!e) return { title: 'غير موجود', body: empty('القيد غير موجود') };
  const d = describeEntry(ctx.state, e);
  const replaced = e.voided?.replacedBy ? ctx.state.entryById.get(e.voided.replacedBy) : null;
  const original = e.replaces ? ctx.state.entryById.get(e.replaces) : null;
  const inv = farmData(ctx.state, ctx.today()).invoices.find((i) => i.entryId === e.id);
  const credit = e.partyId && e.kind !== 'party.pay';
  return {
    title: d.label,
    subtitle: d.cycles || '',
    body: h(
      'div',
      {},
      e.voided ? h('div', { class: 'banner bad', text: `ملغى ${F.date(e.voided.date || e.voided.ts.slice(0, 10))}: ${e.voided.reason}${replaced ? ' (حلّ محله قيد معدَّل)' : ''}` }) : null,
      h(
        'div',
        { class: 'card' },
        kv('البيان', d.title, '', { secret: false }),
        d.amount ? kv('المبلغ', F.money(d.amount), d.sign > 0 ? 'pos' : d.sign < 0 ? 'neg' : '', { pg: 'entries' }) : null,
        kv('التاريخ', F.date(e.date), '', { secret: false }),
        e.month && e.month !== e.date.slice(0, 7) ? kv('على حساب شهر', F.month(e.month), '', { secret: false }) : null,
        e.price ? kv('سعر الوحدة', F.money(e.price), '', { pg: 'entries' }) : null,
        e.kind === 'sale' && e.product === 'birds' && e.qty ? kv('عدد الطيور', F.qty(e.qty, { decimals: 0 }), '', { secret: false }) : null,
        credit ? kv(e.kind === 'sale' ? 'التاجر' : 'المورد', personName(e.partyId), '', { secret: false }) : null,
        credit ? kv('المدفوع وقتها', F.money(e.paid), '', { pg: 'entries' }) : null,
        inv ? kv('الباقي آجل الآن', F.money(inv.outstanding), inv.outstanding ? 'neg' : '', { pg: 'entries' }) : null,
        e.due ? kv('ميعاد الاستحقاق', F.date(e.due), '', { secret: false }) : null,
        e.capital ? kv('رأسمالي', 'نعم', '', { secret: false }) : null,
        e.personId && e.kind !== 'payment' ? kv('الشريك', personName(e.personId), '', { secret: false }) : null,
        e.note ? kv('ملاحظة', e.note, '', { secret: false }) : null,
        kv('سُجّل في', F.dateTime(e.ts), '', { secret: false }),
      ),
      e.allocs ? h('div', {}, sectionTitle('على الدورات'), list(e.allocs.map((a) => row({ title: cycleLabel(cycleById(a.cycleId)), subtitle: [a.qty ? `الكمية ${F.qty(a.qty)}` : '', a.personId ? `على حساب ${personName(a.personId)}` : 'بالحصص'].filter(Boolean).join(' · '), value: F.money(a.amount), onclick: () => ctx.nav(`#/cycle/${a.cycleId}`), pg: 'entries' })))) : null,
      e.kind === 'shares' ? h('div', {}, sectionTitle(`الحصص من ${F.date(e.from)}`), list(e.stakes.map((s) => row({ title: personName(s.personId), subtitle: formatShare(s) })))) : null,
      e.kind === 'transfer' ? h('div', { class: 'card' }, kv('من', personName(e.fromId), '', { secret: false }), kv('إلى', personName(e.toId), '', { secret: false })) : null,
      original ? h('div', {}, sectionTitle('القيد الأصلي قبل التعديل'), entryRow(original)) : null,
      replaced ? h('div', {}, sectionTitle('القيد بعد التعديل'), entryRow(replaced)) : null,
      e.voided
        ? null
        : h(
            'div',
            { class: 'btn-row' },
            EDIT[e.kind] ? h('button', { class: 'btn primary', text: 'تعديل', onclick: () => EDIT[e.kind](e) }) : null,
            h('button', { class: 'btn danger', text: 'إلغاء القيد', onclick: async () => (await voidEntryFlow(e)) && ctx.refresh() }),
          ),
      e.kind === 'shares' && !e.voided ? h('p', { class: 'muted small', text: 'لتغيير الحصص سجّل نسخة جديدة من تبويب الشركاء (بتسري من تاريخها)، أو ألغِ هذه النسخة.' }) : null,
      e.replaces ? badge('هذا قيد معدَّل', 'info') : null,
    ),
  };
}

// ---------- كل الحركات: بحث وفلترة ----------
const GROUPS = [
  { value: '', label: 'الكل' },
  { value: 'expense', label: 'مصروفات' },
  { value: 'sale', label: 'مبيعات' },
  { value: 'payment', label: 'دفعات الشركاء' },
  { value: 'party', label: 'سداد/تحصيل' },
  { value: 'log', label: 'اليومية والجرد' },
  { value: 'setup', label: 'حصص ونقل رصيد' },
];
const PERIODS = [
  { value: 'all', label: 'كل الوقت' },
  { value: 'month', label: 'الشهر ده' },
  { value: 'prev', label: 'الشهر اللي فات' },
  { value: '3m', label: 'آخر 3 شهور' },
  { value: 'year', label: 'السنة دي' },
  { value: 'custom', label: 'فترة محددة' },
];
const STATUS = [
  { value: 'active', label: 'السارية' },
  { value: 'voided', label: 'الملغاة' },
  { value: 'all', label: 'الكل' },
];
const BLANK = { q: '', group: '', period: 'all', from: '', to: '', cycleId: '', farmId: '', category: '', product: '', feedType: '', personId: '', status: 'active', credit: false };

// فتح «كل الحركات» بفلاتر جاهزة (من شاشة الطرف أو الدورة).
export function openEntries(filters = {}) {
  Object.assign(ui('entries', BLANK), BLANK, filters);
  ctx.nav('#/entries');
}

function periodRange(f) {
  const today = ctx.today();
  const m = ymOf(today);
  switch (f.period) {
    case 'month':
      return [`${m}-01`, today];
    case 'prev':
      return [`${addMonths(m, -1)}-01`, addDays(`${m}-01`, -1)];
    case '3m':
      return [`${addMonths(m, -2)}-01`, today];
    case 'year':
      return [`${m.slice(0, 4)}-01-01`, today];
    case 'custom':
      return [f.from || null, f.to || null];
    default:
      return [null, null];
  }
}

const byName = (kind) => listEntities(ctx.state, kind, { archived: true }).sort((a, b) => (a.order ?? 50) - (b.order ?? 50) || collator.compare(a.name, b.name));

// الفلاتر الإضافية النشطة كأزرار تتشال بلمسة.
function activeChips(f, redraw) {
  const nm = (kind, id) => entity(ctx.state, kind, id)?.name || '؟';
  const items = [
    f.cycleId && ['cycleId', `الدورة: ${cycleLabel(cycleById(f.cycleId))}`],
    f.farmId && ['farmId', `المزرعة: ${nm('farm', f.farmId)}`],
    f.category && ['category', `البند: ${nm('category', f.category)}`],
    f.feedType && ['feedType', `العلف: ${nm('feedType', f.feedType)}`],
    f.product && ['product', `المنتج: ${PRODUCTS[f.product]?.name || f.product}`],
    f.personId && ['personId', `الطرف: ${nm('person', f.personId)}`],
    f.credit && ['credit', 'الآجل بس'],
    f.status !== 'active' && ['status', STATUS.find((x) => x.value === f.status)?.label || ''],
  ].filter(Boolean);
  if (!items.length) return null;
  return h(
    'div',
    { class: 'chips filters' },
    items.map(([k, label]) => h('button', { type: 'button', class: 'chip on', text: `${label} ✕`, 'aria-label': `شيل فلتر ${label}`, onclick: () => ((f[k] = BLANK[k]), redraw()) })),
    h('button', { type: 'button', class: 'chip', text: 'مسح الكل', onclick: () => (Object.assign(f, { ...BLANK, q: f.q, group: f.group, period: f.period }), redraw()) }),
  );
}

function filtersSheet(f, done) {
  openSheet('فلاتر الحركات', (body, close) => {
    const pick = (opts, v, title) => pickButton([{ value: '', label: 'الكل' }, ...opts], v || '', { title, label: title });
    const cyc = pick(byName('cycle').map((c) => ({ value: c.id, label: cycleLabel(c), hint: c.archived ? 'مؤرشفة' : '' })), f.cycleId, 'الدورة');
    const farm = pick(byName('farm').map((x) => ({ value: x.id, label: x.name })), f.farmId, 'المزرعة');
    const cat = pick(byName('category').map((x) => ({ value: x.id, label: x.name })), f.category, 'بند المصروف');
    const ft = pick(byName('feedType').map((x) => ({ value: x.id, label: x.name })), f.feedType, 'نوع العلف');
    const prod = pick(Object.entries(PRODUCTS).map(([value, p]) => ({ value, label: p.name })), f.product, 'المنتج');
    const who = pick(byName('person').map((x) => ({ value: x.id, label: x.name, hint: [x.supplier ? 'مورد' : '', x.customer ? 'تاجر' : ''].filter(Boolean).join(' · ') })), f.personId, 'المورد/التاجر/الشريك');
    const status = pickButton(STATUS, f.status, { title: 'الحالة', label: 'الحالة' });
    const credit = checkbox('الآجل بس (اللي فيه جزء متسجلش كاش)', !!f.credit);
    const from = h('input', { type: 'date', value: f.from || '' });
    const to = h('input', { type: 'date', value: f.to || '' });
    body.append(
      field('الدورة', cyc),
      field('المزرعة', farm),
      field('الطرف (مورد، تاجر، أو شريك)', who),
      field('بند المصروف', cat),
      field('نوع العلف', ft),
      field('المنتج المباع', prod),
      h('div', { class: 'grid2' }, field('من تاريخ', from), field('إلى تاريخ', to)),
      field('الحالة', status),
      credit,
      h(
        'div',
        { class: 'btn-row' },
        h('button', {
          type: 'button',
          class: 'btn primary',
          text: 'عرض',
          onclick: () => {
            Object.assign(f, { cycleId: cyc.value, farmId: farm.value, category: cat.value, feedType: ft.value, product: prod.value, personId: who.value, status: status.value, credit: credit.input.checked });
            if (from.value || to.value) Object.assign(f, { period: 'custom', from: from.value, to: to.value });
            close();
            done();
          },
        }),
        h('button', { type: 'button', class: 'btn', text: 'مسح الفلاتر', onclick: () => (Object.assign(f, { ...BLANK, q: f.q }), close(), done()) }),
      ),
    );
  });
}

export function entriesScreen() {
  const f = ui('entries', BLANK);
  const top = h('div', {});
  const box = h('div', {});
  const drawList = () => {
    const [from, to] = periodRange(f);
    const res = searchEntries(ctx.state, { ...f, from, to });
    const t = res.totals;
    box.replaceChildren(
      h('div', { class: 'stats' }, stat('الحركات', F.num(t.count), { pg: 'entries', pk: 'entries|count' }), stat('الوارد', F.money(t.in), { valueClass: t.in ? 'pos' : '', pg: 'entries' }), stat('المنصرف', F.money(t.out), { valueClass: t.out ? 'neg' : '', pg: 'entries' })),
      entryList(res.entries, { cycleId: f.cycleId || null, emptyText: 'مفيش حركات بالشروط دي' }),
    );
  };
  const extraCount = () => ['cycleId', 'farmId', 'category', 'feedType', 'product', 'personId', 'credit'].filter((k) => f[k]).length + (f.status !== 'active' ? 1 : 0);
  const drawTop = () => {
    const [from, to] = periodRange(f);
    // replaceChildren تكتب null كنص، فالعناصر الاختيارية تتشال قبلها.
    const parts = [
      chips(GROUPS, f.group, (v) => ((f.group = v), drawList())),
      chips(PERIODS, f.period, (v) => {
        f.period = v;
        if (v === 'custom') return filtersSheet(f, redraw);
        redraw();
      }),
      f.period === 'custom' && (from || to) ? h('div', { class: 'muted small', text: `الفترة: ${from ? F.date(from) : 'البداية'} ← ${to ? F.date(to) : 'النهارده'}` }) : null,
      h('div', { class: 'btn-row' }, h('button', { type: 'button', class: 'btn', text: extraCount() ? `فلاتر (${F.num(extraCount())})` : 'فلاتر: الدورة، البند، الطرف…', onclick: () => filtersSheet(f, redraw) })),
      activeChips(f, redraw),
    ];
    top.replaceChildren(...parts.filter(Boolean));
  };
  const redraw = () => {
    drawTop();
    drawList();
  };
  const search = h('input', { class: 'search', type: 'search', placeholder: 'بحث: بند، تاجر، دورة، ملاحظة، مبلغ، تاريخ…', value: f.q, 'aria-label': 'بحث' });
  let timer = null;
  search.addEventListener('input', () => {
    clearTimeout(timer);
    timer = setTimeout(() => ((f.q = search.value.trim()), drawList()), 180);
  });
  redraw();
  const idle = globalThis.requestIdleCallback || ((fn) => setTimeout(fn, 400));
  idle(() => warmSearch(ctx.state));
  return { title: 'كل الحركات', body: h('div', {}, search, top, box) };
}
