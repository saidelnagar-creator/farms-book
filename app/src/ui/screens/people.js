// الشركاء (أرصدتهم في كل الدورات وكشف مجمّع) والآجل (الموردين والتجار: الفواتير والسداد والتحصيل).
import { h } from '../dom.js';
import { ctx, F } from '../ctx.js';
import { badge, checkbox, chips, empty, kv, list, row, sectionTitle, stat, textInput } from '../components.js';
import { pagedList, signClass, ui, collator } from '../widgets.js';
import { openEntries } from './entry.js';
import { partyActivity } from '../../core/modules/farms/reports.js';
import { PRODUCTS } from '../../core/modules/farms/config.js';
import { addDays, addMonths, ymOf } from '../../core/util.js';
import { entity, listEntities } from '../../core/engine.js';
import { formatShare } from '../../core/shares.js';
import { farmData, personStatement, personSummary } from '../../core/modules/farms/calc.js';
import { ME } from '../../core/modules/common.js';
import { paymentForm } from '../forms/partners.js';
import { partyPayForm } from '../forms/money.js';
import { cycleLabel } from '../forms/widgets.js';
import { simpleEntityForm } from '../forms-common.js';

const phone = { key: 'phone', label: 'رقم الهاتف', make: (it) => Object.assign(textInput(it?.phone || ''), { inputMode: 'tel' }), read: (el) => el.value.trim() || undefined };
// تصنيف الطرف: مورد (بنشتري منه) و/أو تاجر (بنبيع له) — يرتّب القوائم في نماذج الشراء والبيع.
const supplierTag = { key: 'supplier', label: 'التصنيف', make: (it) => checkbox('مورد (بنشتري منه)', !!it?.supplier), read: (el) => el.input.checked };
const customerTag = { key: 'customer', label: '', make: (it) => checkbox('تاجر (بنبيع له)', !!it?.customer), read: (el) => el.input.checked };
const search = (f, draw) => {
  const el = h('input', { class: 'search', type: 'search', placeholder: 'بحث بالاسم…', value: f.q, 'aria-label': 'بحث' });
  el.addEventListener('input', () => ((f.q = el.value.trim()), draw()));
  return el;
};

// ---------- الشركاء ----------
export function partnersScreen() {
  const f = ui('partners', { q: '' });
  const data = farmData(ctx.state, ctx.today());
  const totals = new Map();
  for (const C of data.cycles.values())
    for (const P of C.people.values()) {
      if (!P.everStake && !P.paidIn && !P.paidOut) continue;
      const t = totals.get(P.personId) || { total: 0, cycles: 0, active: 0 };
      t.total += P.position;
      t.cycles++;
      if (P.share && (C.cycle.status || 'active') === 'active') t.active++;
      totals.set(P.personId, t);
    }
  const people = [...totals.keys()].map((id) => entity(ctx.state, 'person', id)).filter(Boolean).sort((a, b) => (a.id === ME ? -1 : b.id === ME ? 1 : collator.compare(a.name, b.name)));
  const box = h('div', {});
  const draw = () => {
    const shown = people.filter((p) => !f.q || p.name.includes(f.q));
    box.replaceChildren(shown.length ? list(shown.map((p) => row({ title: p.name, subtitle: `${F.num(totals.get(p.id).active)} دورة شغالة${totals.get(p.id).cycles > totals.get(p.id).active ? ` من ${F.num(totals.get(p.id).cycles)}` : ''}`, value: F.money(totals.get(p.id).total), valueClass: signClass(totals.get(p.id).total), onclick: () => ctx.nav(`#/person/${p.id}`) }))) : empty('لا يوجد شركاء بعد — أضفهم من حصص الدورة'));
  };
  draw();
  return { title: 'الشركاء', root: true, body: h('div', {}, search(f, draw), box, h('p', { class: 'muted small', text: 'الرقم = مجموع رصيده في كل الدورات: موجب له عندك، سالب عليه لك.' })), fab: { label: 'دفعة', onclick: () => paymentForm({}) } };
}

const KIND = { paid: 'دفع', received: 'استلم', transfer: 'نقل رصيد', month: 'نصيبه من', capital: 'تأسيس', lay: 'بشاير' };
export function personScreen({ id }) {
  const p = entity(ctx.state, 'person', id);
  if (!p) return { title: 'غير موجود', body: empty('الشخص غير موجود') };
  const data = farmData(ctx.state, ctx.today());
  const s = personSummary(data, id);
  const party = data.parties.get(id);
  const f = ui(`person-${id}`, { all: false });
  const lines = personStatement(data, id).slice().reverse();
  const shown = f.all ? lines : lines.slice(0, 40);
  const cname = (cid) => data.cycles.get(cid)?.cycle.name || '؟';
  return {
    title: p.name,
    subtitle: p.id === ME ? 'المدير' : p.phone || '',
    body: h(
      'div',
      {},
      h('div', { class: 'stats' }, stat('رصيده في كل الدورات', F.money(s.total), { valueClass: signClass(s.total), cls: 'primary', hint: s.total >= 0 ? 'له عندك' : 'عليه لك', pg: 'partners' }), party ? stat('الآجل', F.money(party.net), { valueClass: signClass(party.net), hint: party.net >= 0 ? 'لينا عنده' : 'علينا له', onclick: () => ctx.nav(`#/party/${id}`), pg: 'parties' }) : null),
      h('div', { class: 'btn-row' }, h('button', { class: 'btn primary', text: 'دفع لي', onclick: () => paymentForm({ personId: id, dir: 'in' }) }), h('button', { class: 'btn', text: 'سلّمته', onclick: () => paymentForm({ personId: id, dir: 'out' }) }), h('button', { class: 'btn', text: 'تعديل البيانات', onclick: () => simpleEntityForm('person', 'شخص', p, { extra: [phone] }) })),
      sectionTitle('في كل دورة'),
      s.rows.length ? list(s.rows.map((r) => row({ title: cycleLabel(r.cycle), subtitle: [r.share ? formatShare(r.share) : 'خرج', `دفع ${F.money(r.paidIn)}`, r.paidOut ? `استلم ${F.money(r.paidOut)}` : '', `نصيبه ${F.money(r.results)}`].filter(Boolean).join(' · '), value: F.money(r.position), valueClass: signClass(r.position), onclick: () => ctx.nav(`#/cycle/${r.cycleId}/person/${id}`), pg: 'partners' }))) : empty('ليس شريكاً في أي دورة'),
      sectionTitle('كشف مجمّع'),
      shown.length ? list(shown.map((l) => row({ title: `${KIND[l.kind]}${l.month ? ` ${F.month(l.month)}` : ''} — ${cname(l.cycleId)}`, subtitle: `${F.date(l.date)} · الإجمالي بعدها ${F.money(l.balance)}`, value: F.money(l.amount, { sign: true }), valueClass: signClass(l.amount), onclick: l.entry ? () => ctx.nav(`#/entry/${l.entry.id}`) : () => ctx.nav(`#/cycle/${l.cycleId}/month/${l.month}`), pg: 'partners', pk: 'partners|statement' }))) : empty('لا حركات'),
      lines.length > 40 && !f.all ? h('button', { class: 'btn block', text: `عرض الكل (${F.num(lines.length)})`, onclick: () => ((f.all = true), ctx.refresh()) }) : null,
      p.note ? h('div', { class: 'card' }, kv('ملاحظة', p.note, '', { secret: false })) : null,
    ),
  };
}

// ---------- الآجل: الموردين والتجار ----------
export function partiesScreen() {
  const f = ui('parties', { q: '' });
  const data = farmData(ctx.state, ctx.today());
  const tagged = listEntities(ctx.state, 'person').filter((p) => p.supplier || p.customer);
  // كل من اتعامل معاه (كاش أو آجل) أو متعلّم مورد/تاجر.
  const dealt = new Set();
  for (const e of ctx.state.entries) if (e.partyId && !e.voided) dealt.add(e.partyId);
  const ids = new Set([...data.parties.keys(), ...dealt, ...tagged.map((p) => p.id)]);
  const late = new Set(data.invoices.filter((i) => i.outstanding > 0 && i.due && i.due < ctx.today()).map((i) => i.partyId));
  const people = [...ids].map((id) => entity(ctx.state, 'person', id)).filter(Boolean).sort((a, b) => collator.compare(a.name, b.name));
  let ap = 0;
  let ar = 0;
  for (const P of data.parties.values()) {
    if (P.net < 0) ap -= P.net;
    else ar += P.net;
  }
  const box = h('div', {});
  const draw = () => {
    const shown = people.filter((p) => !f.q || p.name.includes(f.q));
    box.replaceChildren(
      shown.length
        ? list(
            shown.map((p) => {
              const P = data.parties.get(p.id);
              const kind = [p.supplier ? 'مورد' : '', p.customer ? 'تاجر' : ''].filter(Boolean).join(' و');
              return row({ title: p.name, subtitle: [kind, ...(P ? [P.ap ? `علينا ${F.money(P.ap)}` : '', P.ar ? `لينا ${F.money(P.ar)}` : '', !P.ap && !P.ar ? 'مسوّى' : ''] : [dealt.has(p.id) ? 'تعامل كاش' : 'لا تعامل بعد'])].filter(Boolean).join(' · '), value: P ? F.money(P.net) : '', valueClass: signClass(P?.net || 0), badge: late.has(p.id) ? badge('متأخر', 'bad') : null, onclick: () => ctx.nav(`#/party/${p.id}`) });
            }),
          )
        : empty('لا يوجد موردين أو تجار بعد — اختر المورد/التاجر في المصروف أو البيع'),
    );
  };
  draw();
  return {
    title: 'الموردين والتجار',
    root: true,
    body: h('div', {}, h('div', { class: 'stats' }, stat('علينا للموردين', F.money(ap), { valueClass: ap ? 'neg' : '', pg: 'parties' }), stat('لينا عند التجار', F.money(ar), { valueClass: ar ? 'pos' : '', pg: 'parties' })), search(f, draw), box, h('p', { class: 'muted small', text: 'الرقم موجب = لينا عنده، سالب = علينا له. السداد والتحصيل يغطي أقدم فاتورة أولاً.' })),
    fab: { label: 'سداد/تحصيل', onclick: () => partyPayForm({}) },
  };
}

const PARTY_PERIODS = [
  { value: 'all', label: 'كل الوقت' },
  { value: 'month', label: 'الشهر ده' },
  { value: 'prev', label: 'الشهر اللي فات' },
  { value: '3m', label: 'آخر 3 شهور' },
  { value: 'year', label: 'السنة دي' },
];
function periodOf(v) {
  const today = ctx.today();
  const m = ymOf(today);
  if (v === 'month') return { from: `${m}-01`, to: today };
  if (v === 'prev') return { from: `${addMonths(m, -1)}-01`, to: addDays(`${m}-01`, -1) };
  if (v === '3m') return { from: `${addMonths(m, -2)}-01`, to: today };
  if (v === 'year') return { from: `${m.slice(0, 4)}-01-01`, to: today };
  return {};
}

// التعاملات: الكميات ومتوسط السعر لكل بند مشترى ومنتج مباع.
function dealsTab(id, f) {
  const a = partyActivity(ctx.state, id, periodOf(f.period));
  const t = a.totals;
  const nm = (kind, x) => entity(ctx.state, kind, x)?.name || '';
  const buyRow = (b) => {
    const unit = nm('category', b.category) ? entity(ctx.state, 'category', b.category)?.unit || '' : '';
    const title = [nm('category', b.category) || b.category, b.feedType ? nm('feedType', b.feedType) : ''].filter(Boolean).join(' — ');
    const sub = [`${F.num(b.count)} مرة`, b.qty ? `${F.qty(b.qty)} ${unit}` : '', b.avg !== null ? `متوسط ${F.money(b.avg)}${unit ? `/${unit}` : ''}` : '', b.last ? `آخر سعر ${F.money(b.last.price)} (${F.date(b.last.date)})` : ''].filter(Boolean).join(' · ');
    return row({ title, subtitle: sub, value: F.money(b.amount), valueClass: 'neg', onclick: () => openEntries({ personId: id, group: 'expense', category: b.category, feedType: b.feedType || '' }), pg: 'parties' });
  };
  const saleRow = (x) => {
    const p = PRODUCTS[x.product];
    const title = [p?.name || x.product, x.grade ? nm('grade', x.grade) : ''].filter(Boolean).join(' — ');
    const unit = x.product === 'birds' ? 'طائر' : p?.unit || '';
    const sub = [`${F.num(x.count)} مرة`, x.qty ? `${F.qty(x.qty)} ${unit}` : '', x.weight ? `${F.qty(x.weight)} كجم` : '', x.avg !== null ? `متوسط ${F.money(x.avg)}${unit ? `/${unit}` : ''}` : '', x.avgKg !== null ? `متوسط الكيلو ${F.money(x.avgKg)}` : '', x.last ? `آخر سعر ${F.money(x.last.price)} (${F.date(x.last.date)})` : ''].filter(Boolean).join(' · ');
    return row({ title, subtitle: sub, value: F.money(x.amount), valueClass: 'pos', onclick: () => openEntries({ personId: id, group: 'sale', product: x.product }), pg: 'parties' });
  };
  return h(
    'div',
    {},
    chips(PARTY_PERIODS, f.period, (v) => ((f.period = v), ctx.refresh())),
    h('div', { class: 'stats' }, t.bought ? stat('اشترينا منه', F.money(t.bought), { hint: t.bought > t.boughtCash ? `منه آجل ${F.money(t.bought - t.boughtCash)}` : 'كله كاش', pg: 'parties' }) : null, t.sold ? stat('بعنا له', F.money(t.sold), { hint: t.sold > t.soldCash ? `منه آجل ${F.money(t.sold - t.soldCash)}` : 'كله كاش', pg: 'parties' }) : null, t.paid ? stat('سددنا له', F.money(t.paid), { pg: 'parties' }) : null, t.collected ? stat('حصّلنا منه', F.money(t.collected), { pg: 'parties' }) : null),
    a.buys.length ? h('div', {}, sectionTitle('اشترينا'), list(a.buys.map(buyRow))) : null,
    a.sales.length ? h('div', {}, sectionTitle('بعنا'), list(a.sales.map(saleRow))) : null,
    !t.count ? empty('مفيش تعاملات في الفترة دي') : null,
    h('p', { class: 'muted small', text: 'المتوسط مرجّح بالكميات. اضغط على أي بند تشوف حركاته.' }),
  );
}

function accountTab(id, data, P) {
  const invoices = data.invoices.filter((i) => i.partyId === id).slice().reverse();
  const open = invoices.filter((i) => i.outstanding > 0);
  const paidInv = invoices.filter((i) => !i.outstanding);
  const pays = P ? P.pays.slice().reverse() : [];
  const invRow = (i) => {
    const e = ctx.state.entryById.get(i.entryId);
    const late = i.due && i.due < ctx.today() && i.outstanding > 0;
    return row({ title: `${i.dir === 'ap' ? 'شراء آجل' : 'بيع آجل'} ${F.date(i.date)}`, subtitle: [`الإجمالي الآجل ${F.money(i.total)}`, i.due ? `الاستحقاق ${F.date(i.due)}` : '', e?.note].filter(Boolean).join(' · '), value: F.money(i.outstanding), valueClass: i.outstanding ? (i.dir === 'ap' ? 'neg' : 'pos') : '', badge: late ? badge('متأخر', 'bad') : i.outstanding ? null : badge('اتسدد', 'ok'), onclick: () => ctx.nav(`#/entry/${i.entryId}`), pg: 'parties' });
  };
  const payRow = (x) => row({ title: x.dir === 'out' ? 'سداد له' : 'تحصيل منه', subtitle: [F.date(x.date), x.note].filter(Boolean).join(' · '), value: F.money(x.amount), onclick: () => ctx.nav(`#/entry/${x.id}`), pg: 'parties' });
  return h(
    'div',
    {},
    sectionTitle('فواتير لسه عليها فلوس'),
    open.length ? pagedList(open, invRow, { limit: 30 }) : empty('لا شيء متبقي'),
    sectionTitle('السداد والتحصيل'),
    pays.length ? pagedList(pays, payRow, { limit: 20 }) : empty('لا يوجد'),
    paidInv.length ? h('div', {}, sectionTitle('فواتير آجل اتسددت'), pagedList(paidInv, invRow, { limit: 20 })) : null,
  );
}

export function partyScreen({ id }) {
  const p = entity(ctx.state, 'person', id);
  if (!p) return { title: 'غير موجود', body: empty('غير موجود') };
  const f = ui(`party-${id}`, { tab: 'account', period: 'all' });
  const data = farmData(ctx.state, ctx.today());
  const P = data.parties.get(id);
  return {
    title: p.name,
    subtitle: [p.supplier ? 'مورد' : '', p.customer ? 'تاجر' : ''].filter(Boolean).join(' · ') || 'مورد / تاجر',
    body: h(
      'div',
      {},
      h('div', { class: 'stats' }, stat('الصافي', F.money(P?.net || 0), { valueClass: signClass(P?.net || 0), cls: 'primary', hint: (P?.net || 0) >= 0 ? 'لينا عنده' : 'علينا له', pg: 'parties' }), stat('علينا له', F.money(P?.ap || 0), { pg: 'parties', hint: P?.advanceAp ? `ومدفوع مقدماً ${F.money(P.advanceAp)}` : '' }), stat('لينا عنده', F.money(P?.ar || 0), { pg: 'parties', hint: P?.advanceAr ? `ودفع مقدماً ${F.money(P.advanceAr)}` : '' })),
      h('div', { class: 'btn-row' }, h('button', { class: 'btn primary', text: 'سداد له', onclick: () => partyPayForm({ partyId: id, dir: 'out' }) }), h('button', { class: 'btn', text: 'تحصيل منه', onclick: () => partyPayForm({ partyId: id, dir: 'in' }) }), h('button', { class: 'btn', text: 'كل حركاته', onclick: () => openEntries({ personId: id }) }), h('button', { class: 'btn', text: 'تعديل البيانات', onclick: () => simpleEntityForm('person', 'شخص', p, { extra: [phone, supplierTag, customerTag] }) })),
      chips(
        [
          { value: 'account', label: 'الحساب والآجل' },
          { value: 'deals', label: 'الكميات والأسعار' },
        ],
        f.tab,
        (v) => ((f.tab = v), ctx.refresh()),
      ),
      f.tab === 'deals' ? dealsTab(id, f) : accountTab(id, data, P),
    ),
  };
}
