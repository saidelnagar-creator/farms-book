// المزارع والدورات: قائمة المزارع، المزرعة، الدورة (ملخص/الشهور/الشركاء/الحركات/المؤشرات/العلف)، الشهر، كشف شريك في دورة.
import { h } from '../dom.js';
import { ctx, F } from '../ctx.js';
import { badge, chips, empty, kv, list, row, sectionTitle, stat, table } from '../components.js';
import { entryList, signClass, ui, collator } from '../widgets.js';
import { entity, listEntities } from '../../core/engine.js';
import { QTY } from '../../core/money.js';
import { formatShare } from '../../core/shares.js';
import { CYCLE_KINDS, CYCLE_STATUS, PRODUCTS } from '../../core/modules/farms/config.js';
import { aggregateMonths, cycleData, cycleStatement, farmData, monthKpis } from '../../core/modules/farms/calc.js';
import { feedTypesOf } from '../../core/modules/farms/reports.js';
import { openEntries } from './entry.js';
import { expenseForm, saleForm } from '../forms/money.js';
import { exitForm, joinForm, openingForm, paymentForm, sellForm, sharesForm } from '../forms/partners.js';
import { countForm, cycleForm, dailyForm, farmForm, flockForm, toggleMonthClose } from '../forms/farm.js';
import { cycleLabel, personName } from '../forms/widgets.js';
import { quickAdd } from './home.js';

const PG = 'farms';
const st = (label, value, o = {}) => stat(label, value, { pg: PG, ...o });
const statusBadge = (c) => (c.archived ? badge('مؤرشفة', '') : badge(CYCLE_STATUS[c.status || 'active'], c.status === 'closed' ? '' : c.status === 'sold' ? 'warn' : 'ok'));
const round = (x, d = 0) => Math.round(x * 10 ** d) / 10 ** d;
const pct = (x, d = 0) => (x === null || x === undefined ? '—' : F.pct(x, d));
const phaseName = (r) => (r.phase === 'regular' ? 'منتظم' : r.lay ? 'بشاير' : 'تأسيس');

// ---------- المزارع ----------
export function farmsScreen() {
  const f = ui('farms', { archived: false });
  const data = farmData(ctx.state, ctx.today());
  const farms = listEntities(ctx.state, 'farm', { archived: f.archived }).sort((a, b) => collator.compare(a.name, b.name));
  const cycles = [...data.cycles.values()].filter((C) => f.archived || !C.cycle.archived);
  const body = h('div', {});
  const groups = [...farms.map((fm) => ({ farm: fm, list: cycles.filter((C) => C.cycle.farmId === fm.id) })), { farm: null, list: cycles.filter((C) => !C.cycle.farmId || !entity(ctx.state, 'farm', C.cycle.farmId)) }];
  for (const g of groups) {
    if (!g.farm && !g.list.length) continue;
    const active = g.list.filter((C) => (C.cycle.status || 'active') === 'active');
    body.append(
      sectionTitle(g.farm ? g.farm.name : 'بدون مزرعة', g.farm ? h('button', { class: 'link', text: 'التفاصيل', onclick: () => ctx.nav(`#/farm/${g.farm.id}`) }) : null),
      g.list.length
        ? list(
            g.list
              .sort((a, b) => ((a.cycle.status || 'active') === 'active' ? 0 : 1) - ((b.cycle.status || 'active') === 'active' ? 0 : 1) || collator.compare(a.cycle.name, b.cycle.name))
              .map((C) => row({ title: C.cycle.name, subtitle: `${CYCLE_KINDS[C.cycle.kind || 'layer']} · ${F.num(C.birdsNow)} طائر · بدأت ${F.date(C.cycle.startDate)}`, value: F.money(C.totals.net), valueClass: signClass(C.totals.net), badge: statusBadge(C.cycle), onclick: () => ctx.nav(`#/cycle/${C.id}`) })),
          )
        : empty('لا توجد دورات'),
      g.farm && active.length > 1 ? h('div', { class: 'muted small', text: `${F.num(active.length)} دورات شغالة · ${F.num(active.reduce((s, C) => s + C.birdsNow, 0))} طائر` }) : null,
    );
  }
  if (!farms.length && !cycles.length) body.append(empty('ابدأ بإضافة مزرعة ثم دورة'));
  body.append(
    h('div', { class: 'btn-row', style: { marginTop: '12px' } }, h('button', { class: 'btn', text: '+ مزرعة', onclick: () => farmForm() }), h('button', { class: 'btn', text: f.archived ? 'إخفاء المؤرشف' : 'إظهار المؤرشف', onclick: () => ((f.archived = !f.archived), ctx.refresh()) })),
  );
  return { title: 'المزارع', root: true, body, fab: { label: 'دورة', onclick: () => cycleForm() } };
}

export function farmScreen({ id }) {
  const fm = entity(ctx.state, 'farm', id);
  if (!fm) return { title: 'غير موجود', body: empty('المزرعة غير موجودة') };
  const data = farmData(ctx.state, ctx.today());
  const cycles = [...data.cycles.values()].filter((C) => C.cycle.farmId === id && !C.cycle.archived);
  const active = cycles.filter((C) => (C.cycle.status || 'active') === 'active');
  const sum = (f) => cycles.reduce((s, C) => s + f(C), 0);
  return {
    title: fm.name,
    subtitle: fm.place || '',
    body: h(
      'div',
      {},
      h('div', { class: 'stats' }, st('الدورات الشغالة', F.num(active.length), { pg: 'other' }), st('الطيور', F.num(active.reduce((s, C) => s + C.birdsNow, 0)), { pg: 'other' }), st('صافي كل الدورات', F.money(sum((C) => C.totals.net)), { valueClass: signClass(sum((C) => C.totals.net)) }), st('نقدية الدورات', F.money(sum((C) => C.cash.total)))),
      sectionTitle('الدورات'),
      cycles.length ? list(cycles.map((C) => row({ title: C.cycle.name, subtitle: `${F.num(C.birdsNow)} طائر`, value: F.money(C.totals.net), valueClass: signClass(C.totals.net), badge: statusBadge(C.cycle), onclick: () => ctx.nav(`#/cycle/${C.id}`) }))) : empty('لا توجد دورات'),
      h('div', { class: 'btn-row', style: { marginTop: '12px' } }, h('button', { class: 'btn primary', text: '+ دورة في المزرعة', onclick: () => cycleForm(null, { farmId: id }) }), h('button', { class: 'btn', text: 'تعديل المزرعة', onclick: () => farmForm(fm) })),
    ),
  };
}

// ---------- الدورة ----------
const TABS = [
  ['summary', 'ملخص'],
  ['months', 'الشهور'],
  ['partners', 'الشركاء'],
  ['entries', 'الحركات'],
  ['kpis', 'المؤشرات'],
  ['feed', 'العلف'],
];

export function cycleScreen({ id, tab = 'summary' }) {
  const C = cycleData(ctx.state, id, ctx.today());
  if (!C) return { title: 'غير موجود', body: empty('الدورة غير موجودة') };
  const c = C.cycle;
  const tabs = chips(TABS.map(([value, label]) => ({ value, label })), tab, (v) => ctx.nav(`#/cycle/${id}${v === 'summary' ? '' : `/${v}`}`));
  const fn = { summary: summaryTab, months: monthsTab, partners: partnersTab, entries: entriesTab, kpis: kpisTab, feed: feedTab }[tab] || summaryTab;
  return { title: c.name, subtitle: [entity(ctx.state, 'farm', c.farmId)?.name, CYCLE_KINDS[c.kind || 'layer']].filter(Boolean).join(' · '), body: h('div', {}, tabs, fn(C)), fab: { label: 'تسجيل', onclick: () => quickAdd({ cycleId: id }) } };
}

function summaryTab(C) {
  const c = C.cycle;
  const t = C.totals;
  const now = C.months.get(ctx.nowMonth());
  const kNow = now ? monthKpis(now, { kg: C.feed.kg ?? 1000 }) : null;
  const layer = (c.kind || 'layer') === 'layer';
  const out = h('div', {});
  if (!C.shares.length) out.append(h('div', { class: 'banner bad' }, h('span', { class: 'grow', text: 'الدورة بدون حصص شركاء — المصروفات والمبيعات مش هتتوزع.' }), h('button', { class: 'btn small', text: 'الحصص', onclick: () => sharesForm(C.id) })));
  if (C.cash.total < 0) out.append(h('div', { class: 'banner info', text: `الدورة صرفت أكتر من فلوسها بـ ${F.money(-C.cash.total)} — متسلّفة من فلوس الدورات التانية (أو من جيبك). سجّل دفعات الشركاء لما يدفعوا.` }));
  out.append(
    h(
      'div',
      { class: 'stats' },
      st('الطيور الآن', F.num(C.birdsNow), { hint: `العمر ${F.num(C.ageDays)} يوم`, pg: 'other' }),
      st(layer ? 'الشهر ده لحد دلوقتي' : 'صافي الدورة', F.money(layer ? kNow?.net ?? 0 : t.net), { valueClass: signClass(layer ? kNow?.net ?? 0 : t.net), cls: 'primary' }),
      st('صافي الدورة كلها', F.money(t.net), { valueClass: signClass(t.net), hint: `مبيعات ${F.money(t.sales)} · مصروفات ${F.money(t.expenses)}` }),
      layer ? st('التأسيس (رأس المال)', F.money(t.establishment), { hint: t.regular.months ? `${F.num(t.regular.months)} شهر منتظم` : 'لسه في التأسيس' }) : st('معامل التحويل', C.kpis.fcr ? F.num(round(C.kpis.fcr, 2)) : '—', { pg: 'other', hint: C.kpis.costPerKg ? `تكلفة الكيلو ${F.money(C.kpis.costPerKg)}` : '' }),
      st('نقدية الدورة', F.money(C.cash.total), { valueClass: signClass(C.cash.total), hint: [C.ar ? `ليها ${F.money(C.ar)}` : '', C.ap ? `عليها ${F.money(C.ap)}` : ''].filter(Boolean).join(' · ') || 'بعد الآجل' }),
      layer ? st('نسبة الإنتاج', pct(kNow?.layRate), { pg: 'other', hint: kNow?.costPerTray ? `تكلفة الطبق ${F.money(kNow.costPerTray)}` : '' }) : st('النافق', pct(C.kpis.mortality, 1), { pg: 'other' }),
    ),
    h(
      'div',
      { class: 'btn-row' },
      h('button', { class: 'btn primary', text: 'إنتاج ونافق', onclick: () => dailyForm({ cycleId: C.id }) }),
      h('button', { class: 'btn', text: 'مصروف', onclick: () => expenseForm({ cycleId: C.id }) }),
      h('button', { class: 'btn', text: 'بيع', onclick: () => saleForm({ cycleId: C.id }) }),
      h('button', { class: 'btn', text: 'دفعة شريك', onclick: () => paymentForm({ cycleId: C.id }) }),
    ),
    sectionTitle('الشركاء الحاليين', h('button', { class: 'link', text: 'التفاصيل', onclick: () => ctx.nav(`#/cycle/${C.id}/partners`) })),
    C.currentShares ? list(C.currentShares.stakes.map((s) => row({ title: personName(s.personId), subtitle: formatShare(s), value: F.money(C.people.get(s.personId)?.position || 0), valueClass: signClass(C.people.get(s.personId)?.position || 0), onclick: () => ctx.nav(`#/cycle/${C.id}/person/${s.personId}`), pg: 'partners' }))) : empty('لا توجد حصص'),
    sectionTitle('آخر الحركات', h('button', { class: 'link', text: 'الكل', onclick: () => ctx.nav(`#/cycle/${C.id}/entries`) })),
    entryList(C.entries.slice().reverse().slice(0, 8), { cycleId: C.id }),
    h(
      'div',
      { class: 'card' },
      kv('تاريخ البداية', F.date(c.startDate), '', { secret: false }),
      kv('عدد الطيور عند البداية', F.num(c.birds || 0), '', { secret: false }),
      c.house ? kv('العنبر', c.house, '', { secret: false }) : null,
      c.breed ? kv('السلالة', c.breed, '', { secret: false }) : null,
      c.layStart ? kv('البشاير', F.date(c.layStart), '', { secret: false }) : null,
      c.settleFrom ? kv('أول شهر منتظم', F.month(c.settleFrom), '', { secret: false }) : null,
      kv('الحالة', CYCLE_STATUS[c.status || 'active'], '', { secret: false }),
      h('div', { class: 'btn-row' }, h('button', { class: 'btn small', text: 'تعديل بيانات الدورة', onclick: () => cycleForm(c) }), h('button', { class: 'btn small', text: 'جرد', onclick: () => countForm({ cycleId: C.id }) }), h('button', { class: 'btn small', text: 'إضافة/خصم طيور', onclick: () => flockForm({ cycleId: C.id }) })),
    ),
  );
  return out;
}

function monthsTab(C) {
  const rows = C.monthList.slice().reverse();
  const layer = (C.cycle.kind || 'layer') === 'layer';
  const out = h('div', {});
  if (!rows.length) return empty('لا توجد شهور');
  if (layer && (C.totals.rearing.months || C.totals.lay.months)) {
    const pre = C.monthList.filter((r) => r.pre && r.count);
    out.append(
      h('div', { class: 'card' }, kv('التأسيس (تربية + بشاير)', F.money(C.totals.establishment), 'neg'), kv('شهور التأسيس', `${F.num(pre.length)} (${pre[0] ? F.month(pre[0].month) : ''} ← ${pre.length ? F.month(pre[pre.length - 1].month) : ''})`, '', { secret: false })),
    );
  }
  out.append(
    list(
      rows.map((r) =>
        row({
          title: F.month(r.month),
          subtitle: [phaseName(r), r.count ? `${F.num(r.count)} حركة` : 'لا حركات', r.eggs.qty ? `${F.qty(r.eggs.qty, { decimals: 0 })} طبق` : ''].filter(Boolean).join(' · '),
          value: F.money(r.opNet + r.capNet),
          valueClass: signClass(r.opNet + r.capNet),
          badge: r.closed ? badge('🔒 مقفول', 'ok') : r.count && r.month < ctx.nowMonth() ? badge('مفتوح', 'warn') : null,
          onclick: () => ctx.nav(`#/cycle/${C.id}/month/${r.month}`),
        }),
      ),
    ),
  );
  return out;
}

function partnersTab(C) {
  const people = [...C.people.values()].filter((p) => p.everStake || p.paidIn || p.paidOut || p.results);
  const out = h('div', {});
  out.append(
    h('div', { class: 'card' }, kv('مجموع أرصدة الشركاء', F.money(C.positionsTotal)), kv('= نقدية الدورة + ليها − عليها', F.money(C.netAssets)), C.unallocated ? kv('غير موزَّع (مفيش حصص)', F.money(C.unallocated), 'neg') : null),
    people.length
      ? list(
          people.map((p) =>
            row({
              title: personName(p.personId),
              subtitle: [p.share ? formatShare(p.share) : 'خرج', `دفع ${F.money(p.paidIn)}`, p.paidOut ? `استلم ${F.money(p.paidOut)}` : '', `نصيبه ${F.money(p.results)}`].filter(Boolean).join(' · '),
              value: F.money(p.position),
              valueClass: signClass(p.position),
              onclick: () => ctx.nav(`#/cycle/${C.id}/person/${p.personId}`),
              pg: 'partners',
            }),
          ),
        )
      : empty('لا يوجد شركاء'),
    h('div', { class: 'muted small', text: 'الرصيد موجب = له عند الدورة (ياخده)، سالب = عليه (يدفعه).' }),
    sectionTitle('تعديل الشركاء'),
    h(
      'div',
      { class: 'btn-row' },
      h('button', { class: 'btn primary', text: 'دفعة شريك', onclick: () => paymentForm({ cycleId: C.id }) }),
      h('button', { class: 'btn', text: 'تعديل الحصص', onclick: () => sharesForm(C.id) }),
      h('button', { class: 'btn', text: 'دخول شريك بطيور', onclick: () => joinForm(C.id) }),
      h('button', { class: 'btn', text: 'خروج شريك', onclick: () => exitForm(C.id) }),
      h('button', { class: 'btn', text: 'بيع حصة', onclick: () => sellForm(C.id) }),
      h('button', { class: 'btn', text: 'بداية من الدفتر', onclick: () => openingForm(C.id) }),
    ),
    sectionTitle('تاريخ الحصص'),
    list(C.shares.slice().reverse().map((s) => row({ title: `من ${F.date(s.from)}`, subtitle: s.stakes.map((x) => `${personName(x.personId)} ${formatShare(x)}`).join(' · ') + (s.note ? ` — ${s.note}` : ''), onclick: () => ctx.nav(`#/entry/${s.id}`) }))),
  );
  return out;
}

function entriesTab(C) {
  const f = ui(`entries-${C.id}`, { kind: '' });
  const kinds = [
    { value: '', label: 'الكل' },
    { value: 'expense', label: 'مصروفات' },
    { value: 'sale', label: 'مبيعات' },
    { value: 'payment', label: 'دفعات' },
    { value: 'log', label: 'إنتاج' },
  ];
  const list = C.entries.filter((e) => !f.kind || e.kind === f.kind).slice().reverse();
  return h('div', {}, chips(kinds, f.kind, (v) => ((f.kind = v), ctx.refresh())), h('button', { class: 'btn small', text: '🔎 بحث وفلترة حركات الدورة', onclick: () => openEntries({ cycleId: C.id }) }), entryList(list, { cycleId: C.id }));
}

function kpisTab(C) {
  const kg = C.feed.kg ?? 1000;
  const layer = (C.cycle.kind || 'layer') === 'layer';
  const out = h('div', {});
  const k = C.kpis;
  if (!layer) {
    out.append(
      h(
        'div',
        { class: 'card' },
        kv('الطيور المدخلة', F.num(k.placed), '', { secret: false }),
        kv('النافق', `${F.num(C.totals.deaths)} · ${pct(k.mortality, 1)}`, '', { secret: false }),
        C.totals.culls ? kv('الفرز', `${F.num(C.totals.culls)} · ${pct(k.cullRate, 1)}`, '', { secret: false }) : null,
        kv('المباع', `${F.qty(C.totals.birdsSold, { decimals: 0 })} طائر · ${F.num(round(k.weightKg))} كجم`, '', { secret: false }),
        kv('متوسط الوزن', k.avgWeight ? `${F.num(round(k.avgWeight, 2))} كجم` : k.lastWeight ? `${F.num(k.lastWeight.grams)} جم (عينة ${F.date(k.lastWeight.date)})` : '—', '', { secret: false }),
        kv('معامل التحويل (علف ÷ لحم)', k.fcr ? F.num(round(k.fcr, 2)) : '—', '', { secret: false }),
        kv('تكلفة الكيلو', k.costPerKg ? F.money(k.costPerKg) : '—', '', { pg: PG }),
        kv('متوسط سعر بيع الكيلو', k.pricePerKg ? F.money(k.pricePerKg) : '—', '', { pg: PG }),
      ),
    );
  }
  const rows = C.monthList.filter((r) => r.count).slice().reverse();
  out.append(
    sectionTitle('شهر بشهر'),
    rows.length
      ? table(
          [{ label: 'الشهر' }, { label: 'الإنتاج', num: true }, { label: 'سعر الطبق', num: true }, { label: 'تكلفة الطبق', num: true }, { label: 'علف/طائر جم', num: true }, { label: 'نافق', num: true }, ...(C.totals.culls ? [{ label: 'فرز', num: true }] : []), { label: 'الصافي', num: true }],
          rows.map((r) => {
            const m = monthKpis(r, { kg });
            return [F.monthShort(r.month) + ' ' + r.month.slice(2, 4), pct(m.layRate), m.eggAvg ? F.money(m.eggAvg) : '—', m.costPerTray ? F.money(m.costPerTray) : '—', m.feedGramsPerBird ? F.num(round(m.feedGramsPerBird)) : '—', F.num(r.deaths), ...(C.totals.culls ? [F.num(r.culls)] : []), F.money(r.opNet + r.capNet)];
          }),
          { pg: PG },
        )
      : empty('لا توجد بيانات'),
    h('p', { class: 'muted small', text: 'نسبة الإنتاج من الإنتاج المسجل (على أيامه) لو موجود، وإلا من المباع. تكلفة الطبق = مصروفات الشهر التشغيلية ÷ الأطباق المباعة = سعر التعادل.' }),
  );
  return out;
}

function feedTab(C) {
  const f = C.feed;
  const unit = f.unit;
  const out = h(
    'div',
    {},
    h(
      'div',
      { class: 'card' },
      kv('الاستهلاك اليومي', f.rate ? `${F.qty(Math.round(f.rate), { decimals: 3 })} ${unit}${f.kg ? ` (${F.num(round((f.rate / QTY) * f.kg))} كجم)` : ''}` : '—', '', { secret: false }),
      kv('مصدر المعدل', { log: 'العلف المستهلك المسجل', count: 'من جردين', buy: 'تقريبي من مشتريات آخر 30 يوم' }[f.source] || 'مفيش بيانات', '', { secret: false }),
      f.kg && f.rate && C.birdsNow ? kv('لكل طائر', `${F.num(round((f.rate / QTY) * f.kg * 1000 / C.birdsNow))} جم في اليوم`, '', { secret: false }) : null,
      kv('المخزون التقديري', f.stock ? `${F.qty(Math.round(f.stock.estimate))} ${unit}` : 'محتاج جرد', '', { secret: false }),
      f.stock ? kv('آخر جرد', `${F.date(f.stock.date)}: ${F.qty(f.stock.counted)} ${unit} + مشترى ${F.qty(f.stock.bought)} − مستهلك ${F.qty(Math.round(f.stock.used))}`, '', { secret: false }) : null,
      kv('يكفي', f.daysLeft === null ? '—' : `${F.num(Math.floor(f.daysLeft))} يوم`, f.daysLeft !== null && f.daysLeft < 5 ? 'neg' : '', { secret: false }),
      h('button', { class: 'btn small', text: 'جرد العلف', onclick: () => countForm({ cycleId: C.id, item: 'feed' }) }),
    ),
    feedTypesSection(C),
    sectionTitle('مشتريات العلف'),
    f.buys.length ? table([{ label: 'التاريخ' }, { label: 'النوع' }, { label: `الكمية (${unit})`, num: true }], f.buys.slice().reverse().slice(0, 30).map((b) => [F.date(b.date), b.feedType ? entity(ctx.state, 'feedType', b.feedType)?.name || '' : '—', F.qty(b.qty)]), { pg: 'other' }) : empty('لا توجد مشتريات علف بكمية'),
  );
  return out;
}

// العلف بالأنواع: المشترى ومتوسط سعره، والمستهلك المسجل في اليومية.
function feedTypesSection(C, byType = C.totals.feedByType) {
  const rows = feedTypesOf({ totals: { feedByType: byType } });
  if (!rows.some((r) => r.feedType)) return null;
  const unit = C.feed.unit;
  return h(
    'div',
    {},
    sectionTitle('العلف بالأنواع'),
    table(
      [{ label: 'النوع' }, { label: `مشترى (${unit})`, num: true }, { label: 'متوسط السعر', num: true }, { label: `مستهلك مسجل`, num: true }],
      rows.map((r) => [r.feedType ? entity(ctx.state, 'feedType', r.feedType)?.name || '؟' : 'غير محدد', r.qty ? F.qty(r.qty) : '—', r.avg !== null ? F.money(r.avg) : '—', r.used ? F.qty(r.used) : '—']),
      { pg: PG },
    ),
  );
}

// ---------- الشهر ----------
export function monthScreen({ id, month }) {
  const C = cycleData(ctx.state, id, ctx.today());
  if (!C) return { title: 'غير موجود', body: empty('الدورة غير موجودة') };
  const r = C.months.get(month) || aggregateMonths([]);
  const k = monthKpis(r, { kg: C.feed.kg ?? 1000 });
  const entries = C.entries.filter((e) => (e.month || e.date.slice(0, 7)) === month).slice().reverse();
  const cats = Object.entries(r.byCategory).sort((a, b) => b[1].amount - a[1].amount);
  const products = [['eggs', r.eggs.amount], ['birds', r.birds.amount], ['manure', r.manure.amount], ['bags', r.bags.amount], ['other', r.other.amount]].filter(([, a]) => a);
  const unit = C.feed.unit;
  return {
    title: F.month(month),
    subtitle: `${C.cycle.name} · ${phaseName(r)}`,
    body: h(
      'div',
      {},
      r.closed ? h('div', { class: 'banner info', text: '🔒 الشهر مقفول بعد التحاسب' }) : null,
      h('div', { class: 'stats' }, st('المبيعات', F.money(r.sales), { valueClass: 'pos' }), st('المصروفات', F.money(r.expenses), { valueClass: 'neg' }), st('الصافي', F.money(r.opNet + r.capNet), { valueClass: signClass(r.opNet + r.capNet), cls: 'primary', hint: r.capNet && !r.pre ? `منه رأسمالي ${F.money(r.capNet)}` : r.pre ? 'يدخل التأسيس' : '' })),
      sectionTitle('المبيعات'),
      products.length ? list(products.map(([p, a]) => row({ title: PRODUCTS[p]?.name || p, subtitle: p === 'eggs' ? `${F.qty(r.eggs.qty, { decimals: 0 })} طبق · متوسط ${k.eggAvg ? F.money(k.eggAvg) : '—'}` : p === 'birds' ? `${F.qty(r.birds.qty, { decimals: 0 })} طائر · ${F.qty(r.birds.weight)} كجم` : '', value: F.money(a) }))) : empty('لا مبيعات'),
      sectionTitle('المصروفات'),
      cats.length ? list(cats.map(([cat, v]) => row({ title: entity(ctx.state, 'category', cat)?.name || cat, subtitle: v.qty ? `${F.qty(v.qty)} ${entity(ctx.state, 'category', cat)?.unit || ''}` : '', value: F.money(v.amount) }))) : empty('لا مصروفات'),
      sectionTitle('نصيب الشركاء'),
      Object.keys(r.byPerson).length ? list(Object.entries(r.byPerson).map(([pid, v]) => row({ title: personName(pid), value: F.money(v), valueClass: signClass(v), pg: 'partners' }))) : empty('لا شيء'),
      sectionTitle('الإنتاج والنافق'),
      h(
        'div',
        { class: 'card' },
        kv('الطيور', `${F.num(r.birdsStart)} أول الشهر · ${F.num(r.birdsEnd)} آخره`, '', { secret: false }),
        kv('الإنتاج اليومي', k.producedPerDay ? `${F.num(round(k.producedPerDay, 1))} طبق ${k.producedFromLog ? '(مسجل)' : '(من المباع)'}` : '—', '', { secret: false }),
        kv('نسبة الإنتاج', pct(k.layRate, 1), '', { secret: false }),
        kv('النافق', `${F.num(r.deaths)}${k.mortality !== null ? ` · ${pct(k.mortality, 2)}` : ''}`, '', { secret: false }),
        r.culls ? kv('الفرز', `${F.num(r.culls)}${k.cullRate !== null ? ` · ${pct(k.cullRate, 2)}` : ''}`, '', { secret: false }) : null,
        ...Object.entries(r.producedByGrade)
          .filter(([, q]) => q)
          .map(([g, q]) => kv(`إنتاج ${entity(ctx.state, 'grade', g)?.name || g}`, `${F.qty(q)} طبق${r.producedTrays ? ` · ${pct(q / r.producedTrays, 1)}` : ''}`, '', { secret: false })),
        k.feedQty ? kv('العلف المشترى', `${F.qty(k.feedQty)} ${unit} · متوسط ${k.feedAvg ? F.money(k.feedAvg) : '—'}`, '', { secret: false }) : null,
        k.feedGramsPerBird ? kv('علف لكل طائر', `${F.num(round(k.feedGramsPerBird))} جم/يوم ${k.feedFromLog ? '(مسجل)' : '(تقريبي من الشراء)'}`, '', { secret: false }) : null,
        k.costPerTray ? kv('تكلفة الطبق (سعر التعادل)', F.money(k.costPerTray), '', { pg: PG }) : null,
      ),
      h('div', { class: 'btn-row', style: { marginTop: '12px' } }, h('button', { class: `btn ${r.closed ? '' : 'primary'}`, text: r.closed ? 'فتح الشهر' : 'إقفال الشهر', onclick: () => toggleMonthClose(id, month, { sales: r.sales, expenses: r.expenses, byPerson: r.byPerson }) })),
      feedTypesSection(C, r.feedByType),
      sectionTitle('حركات الشهر'),
      entryList(entries, { cycleId: id }),
    ),
  };
}

// ---------- كشف حساب شريك في دورة ----------
const KIND = { paid: 'دفع', received: 'استلم', transfer: 'نقل رصيد', month: 'نصيبه من الشهر', capital: 'نصيبه من التأسيس', lay: 'نصيبه من البشاير' };
export function cyclePersonScreen({ id, personId }) {
  const C = cycleData(ctx.state, id, ctx.today());
  if (!C) return { title: 'غير موجود', body: empty('الدورة غير موجودة') };
  const P = C.people.get(personId);
  const lines = cycleStatement(C, personId).slice().reverse();
  return {
    title: personName(personId),
    subtitle: cycleLabel(C.cycle),
    body: h(
      'div',
      {},
      h('div', { class: 'stats' }, st('الرصيد', F.money(P?.position || 0), { valueClass: signClass(P?.position || 0), cls: 'primary', hint: (P?.position || 0) >= 0 ? 'له عند الدورة' : 'عليه للدورة', pg: 'partners' }), st('الحصة الحالية', P?.share ? formatShare(P.share) : 'خرج', { pg: 'other' })),
      h('div', { class: 'btn-row' }, h('button', { class: 'btn primary', text: 'دفعة', onclick: () => paymentForm({ personId, cycleId: id }) }), h('button', { class: 'btn', text: 'كل دوراته', onclick: () => ctx.nav(`#/person/${personId}`) })),
      sectionTitle('كشف الحساب'),
      lines.length ? list(lines.map((l) => row({ title: l.month ? `${KIND[l.kind]} ${F.month(l.month)}` : KIND[l.kind], subtitle: `${F.date(l.date)} · الرصيد بعدها ${F.money(l.balance)}`, value: F.money(l.amount, { sign: true }), valueClass: signClass(l.amount), onclick: l.entry ? () => ctx.nav(`#/entry/${l.entry.id}`) : l.month ? () => ctx.nav(`#/cycle/${id}/month/${l.month}`) : null, pg: 'partners', pk: 'partners|statement' }))) : empty('لا حركات'),
    ),
  };
}
