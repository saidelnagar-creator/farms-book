// تفاصيل أي قيد: البيانات، التقسيم على الدورات، الآجل، سجل التعديل/الإلغاء، وأزرار التعديل والإلغاء.
import { h } from '../dom.js';
import { ctx, F } from '../ctx.js';
import { badge, empty, kv, list, row, sectionTitle } from '../components.js';
import { describeEntry, entity } from '../../core/engine.js';
import { farmData } from '../../core/modules/farms/calc.js';
import { formatShare } from '../../core/shares.js';
import { voidEntryFlow } from '../forms-common.js';
import { entryList, entryRow, ui } from '../widgets.js';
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

// كل الحركات مع بحث.
export function entriesScreen() {
  const f = ui('entries', { q: '' });
  const box = h('div', {});
  const draw = () => {
    const q = f.q;
    const all = ctx.state.entries
      .filter((e) => {
        if (!q) return true;
        const d = describeEntry(ctx.state, e);
        const who = [e.personId, e.partyId, e.fromId, e.toId].filter(Boolean).map((p) => entity(ctx.state, 'person', p)?.name || '').join(' ');
        return `${d.title} ${d.cycles} ${who} ${e.note || ''} ${e.date}`.includes(q);
      })
      .slice()
      .sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
    box.replaceChildren(entryList(all));
  };
  const search = h('input', { class: 'search', type: 'search', placeholder: 'بحث: اسم، بند، دورة، تاريخ…', value: f.q, 'aria-label': 'بحث' });
  search.addEventListener('input', () => ((f.q = search.value.trim()), draw()));
  draw();
  return { title: 'كل الحركات', body: h('div', {}, search, box) };
}
