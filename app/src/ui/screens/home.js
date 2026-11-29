// الرئيسية = الشاشة المجمّعة: السيولة (معاك/ليك/عليك)، التنبيهات، المطلوب منك، مقارنة الدورات، العلف والفلوس الجاية.
import { h } from '../dom.js';
import { ctx, F } from '../ctx.js';
import { badge, empty, list, openSheet, row, sectionTitle, stat, table } from '../components.js';
import { allReminders } from '../../core/overview.js';
import { dashboard } from '../../core/modules/farms/dashboard.js';
import { APP_NAME } from '../../config/version.js';
import { signClass } from '../widgets.js';
import { expenseForm, partyPayForm, saleForm } from '../forms/money.js';
import { paymentForm } from '../forms/partners.js';
import { countForm, cycleForm, dailyForm } from '../forms/farm.js';
import { cycleLabel } from '../forms/widgets.js';

const LEVEL = { overdue: ['متأخر', 'bad'], today: ['اليوم', 'warn'], upcoming: ['قادم', 'info'] };
const ALERT = { bad: ['مهم', 'bad'], warn: ['انتبه', 'warn'], info: ['للعلم', 'info'] };

export function reminderRow(r) {
  const [label, kind] = LEVEL[r.level];
  return row({ title: r.title, subtitle: [F.date(r.due), r.note].filter(Boolean).join(' · '), badge: badge(label, kind), onclick: () => ctx.nav(r.href || '#/reminders') });
}

// نافذة «تسجيل»: كل أنواع الإدخال من مكان واحد.
export function quickAdd({ cycleId = null } = {}) {
  openSheet('تسجيل', (body, close) => {
    const go = (fn) => () => (close(), setTimeout(fn, 30));
    const items = [
      ['🥚 إنتاج ونافق (اليوم/الأسبوع)', go(() => dailyForm({ cycleId }))],
      ['💸 مصروف', go(() => expenseForm({ cycleId }))],
      ['💰 بيع', go(() => saleForm({ cycleId }))],
      ['🤝 دفعة شريك (دفع/استلم)', go(() => paymentForm({ cycleId }))],
      ['📒 سداد لمورد / تحصيل من تاجر', go(() => partyPayForm({}))],
      ['📦 جرد (علف، طيور، نقدية)', go(() => countForm({ cycleId }))],
    ];
    body.append(h('div', { class: 'pick-list' }, items.map(([t, fn]) => h('button', { type: 'button', class: 'pick-opt', onclick: fn }, h('span', { text: t })))));
  });
}

const net = (k) => (k ? F.money(k.net) : '—');
const pct = (x) => (x === null || x === undefined ? '—' : F.pct(x, 0));

export function homeScreen() {
  const store = ctx.store;
  const today = ctx.today();
  const d = dashboard(ctx.state, today);
  const t = d.totals;
  const rem = allReminders(ctx.state, today);
  const body = h('div', {});
  const unsaved = store.unsavedChanges();
  if (store.backupDue()) body.append(h('div', { class: 'banner bad' }, h('span', { class: 'grow', text: `${F.num(unsaved)} تغيير لم يُنسخ خارج الهاتف بعد.` }), h('button', { class: 'btn small', text: 'نسخ احتياطي', onclick: () => ctx.nav('#/backup') })));

  if (!d.data.cycles.size) {
    body.append(
      h('div', { class: 'card' }, h('h3', { text: 'أهلاً بك في دفتر المزارع' }), h('p', { text: 'ابدأ بإضافة أول دورة (قطيع): المزرعة، العنبر، تاريخ البداية وعدد الطيور، ثم حصص الشركاء.' }), h('button', { class: 'btn primary', text: '+ دورة جديدة', onclick: () => cycleForm() })),
    );
    return { title: APP_NAME, subtitle: F.date(today), root: true, body };
  }

  body.append(
    h(
      'div',
      { class: 'stats' },
      stat('الفلوس اللي معاك', F.money(t.cash), { cls: 'primary', valueClass: signClass(t.cash), hint: 'كل المزارع (محسوبة من الحركات)', onclick: () => ctx.nav('#/farms'), pg: 'home' }),
      stat('ليك عند التجار', F.money(t.receivables), { hint: 'بيع آجل لسه محصلش', onclick: () => ctx.nav('#/parties'), pg: 'home' }),
      stat('عليك للموردين', F.money(t.payables), { valueClass: t.payables ? 'neg' : '', hint: 'علف وكتاكيت وأدوية آجل', onclick: () => ctx.nav('#/parties'), pg: 'home' }),
      stat('للشركاء عندك', F.money(t.partnersOwed), { hint: t.partnersOwe ? `وعلى شركاء ليك ${F.money(t.partnersOwe)}` : 'أرصدتهم في الدورات', onclick: () => ctx.nav('#/partners'), pg: 'home' }),
      stat('صافي نصيبك', F.money(t.mine), { valueClass: signClass(t.mine), hint: 'رصيدك كشريك في كل الدورات', onclick: () => ctx.nav('#/person/me'), pg: 'home' }),
      stat('العلف المطلوب', d.feed.amount === null ? '—' : F.money(d.feed.amount), { hint: `للـ${F.num(d.feed.horizon)} يوم الجاية${d.feed.unknown ? ` (${F.num(d.feed.unknown)} دورة بدون بيانات علف)` : ''}`, onclick: () => ctx.nav('#/feed'), pg: 'home' }),
    ),
    d.cashCheck ? h('div', { class: `muted small ${d.cashCheck.diff ? 'neg' : ''}`, text: `آخر جرد نقدية (${F.date(d.cashCheck.date)}): ${F.money(d.cashCheck.reported)} · المحسوب ${F.money(d.cashCheck.expected)}${d.cashCheck.diff ? ` · الفرق ${F.money(d.cashCheck.diff, { sign: true })}` : ' ✓'}` }) : null,
    h('div', { class: 'btn-row' }, h('button', { class: 'btn primary', text: '+ تسجيل', onclick: () => quickAdd() }), h('button', { class: 'btn', text: 'إنتاج اليوم', onclick: () => dailyForm() })),
  );

  if (d.alerts.length) body.append(sectionTitle('تنبيهات القرار'), list(d.alerts.slice(0, 8).map((a) => row({ title: a.title, subtitle: a.hint, badge: badge(...ALERT[a.level]), onclick: () => ctx.nav(a.href), pg: 'home' }))));
  const urgent = rem.filter((r) => r.level !== 'upcoming' && !r.id.startsWith('due-'));
  if (urgent.length) body.append(sectionTitle('مطلوب منك', h('button', { class: 'link', text: 'الكل', onclick: () => ctx.nav('#/reminders') })), list(urgent.slice(0, 5).map(reminderRow)));

  body.append(
    sectionTitle('الدورات الشغالة', h('button', { class: 'link', text: 'المزارع', onclick: () => ctx.nav('#/farms') })),
    d.rows.length
      ? list(
          d.rows.map((r) =>
            row({
              title: cycleLabel(r.cycle),
              subtitle: [`${F.num(r.birds)} طائر · ${F.num(r.ageDays)} يوم`, r.kCur?.layRate ? `إنتاج ${pct(r.kCur.layRate)}` : r.kLast?.layRate ? `إنتاج ${pct(r.kLast.layRate)} (الشهر اللي فات)` : '', r.feedDays !== null ? `علف ${F.num(Math.floor(r.feedDays))} يوم` : ''].filter(Boolean).join(' · '),
              value: F.money(r.kCur?.net ?? 0),
              valueClass: signClass(r.kCur?.net ?? 0),
              onclick: () => ctx.nav(`#/cycle/${r.id}`),
              pg: 'home',
              pk: `home|cycle-${r.id}`,
            }),
          ),
        )
      : empty('لا توجد دورات شغالة'),
    h('div', { class: 'muted small', text: 'الرقم = نتيجة الشهر الحالي لحد دلوقتي (مبيعات − مصروفات).' }),
  );

  if (d.rows.length > 1)
    body.append(
      sectionTitle('مقارنة الدورات'),
      table(
        [{ label: 'الدورة' }, { label: 'الشهر ده', num: true }, { label: 'اللي فات', num: true }, { label: 'الإنتاج', num: true }, { label: 'تكلفة الطبق', num: true }, { label: 'النقدية', num: true }],
        d.rows.map((r) => [r.cycle.name, net(r.kCur), net(r.kLast), pct(r.kLast?.layRate ?? r.kCur?.layRate), r.kLast?.costPerTray ? F.money(r.kLast.costPerTray) : '—', F.money(r.cash)]),
        { pg: 'home' },
      ),
    );

  const p = d.prices;
  body.append(
    sectionTitle('الأسعار', h('button', { class: 'link', text: 'التفاصيل', onclick: () => ctx.nav('#/prices') })),
    list(
      row({ title: 'طبق البيض (آخر أسبوعين)', subtitle: p.egg.before ? `قبلها ${F.money(p.egg.before)}` : '', value: p.egg.now ? F.money(p.egg.now) : '—', pg: 'home', pk: 'home|egg-price', onclick: () => ctx.nav('#/prices') }),
      row({ title: `العلف (آخر سعر لل${d.feed.unit || 'وحدة'})`, subtitle: p.feed.avg ? `متوسط 3 شهور ${F.money(p.feed.avg)}` : '', value: p.feed.last ? F.money(p.feed.last.price) : '—', pg: 'home', pk: 'home|feed-price', onclick: () => ctx.nav('#/prices') }),
      p.meat ? row({ title: 'كيلو اللحم (آخر شهر)', value: F.money(p.meat), pg: 'home', pk: 'home|meat-price', onclick: () => ctx.nav('#/prices') }) : null,
    ),
  );
  return { title: APP_NAME, subtitle: F.date(today), root: true, body, fab: { label: 'تسجيل', onclick: () => quickAdd() } };
}

// العلف: لكل دورة المعدل والمخزون وكام يوم يكفي، والمطلوب للأيام الجاية.
export function feedScreen() {
  const d = dashboard(ctx.state, ctx.today());
  const f = d.feed;
  const unit = f.unit;
  const body = h(
    'div',
    {},
    h('div', { class: 'stats' }, stat(`المطلوب شراؤه (${F.num(f.horizon)} يوم)`, `${F.qty(f.qty)} ${unit}`, { pg: 'home' }), stat('بآخر سعر', f.amount === null ? '—' : F.money(f.amount), { pg: 'home' })),
    f.rows.length
      ? table(
          [{ label: 'الدورة' }, { label: `اليومي (${unit})`, num: true }, { label: 'المخزون', num: true }, { label: 'يكفي (يوم)', num: true }, { label: 'يلزم شراء', num: true }],
          f.rows.map((r) => [r.name, F.qty(Math.round(r.rate), { decimals: 3 }), r.stock === null ? '؟' : F.qty(r.stock), r.daysLeft === null ? '—' : F.num(Math.floor(r.daysLeft)), F.qty(r.toBuy)]),
          { pg: 'other' },
        )
      : empty('مفيش بيانات علف كفاية'),
    h('p', { class: 'muted small', text: 'المعدل اليومي: من «العلف المستهلك» في التسجيل اليومي، أو من جردين ورا بعض، أو تقريبي من مشتريات آخر 30 يوم. المخزون يحتاج جرد واحد على الأقل («جرد ← العلف في المخزن»). الدورة اللي مخزونها «؟» محسوب لها المطلوب كامل.' }),
  );
  return { title: 'العلف والفلوس الجاية', body };
}
