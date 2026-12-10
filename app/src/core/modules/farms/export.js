// تصدير إكسيل (دالة خالصة تعيد الشيتات؛ الواجهة تبنيها بـ buildXlsx): ملف يُقرأ بدون التطبيق.
// الشيتات: الملخص، الدورات، الشركاء، الآجل، الشهور، الحركات.
import { describeEntry, entity, listEntities } from '../../engine.js';
import { QTY } from '../../money.js';
import { formatShare } from '../../shares.js';
import { todayISO } from '../../util.js';
import { CYCLE_KINDS, CYCLE_STATUS } from './config.js';
import { farmData, monthKpis } from './calc.js';
import { moneyTotals } from './dashboard.js';

const L = (u) => (u === null || u === undefined ? '' : u / 100);
const Qn = (u) => (u === null || u === undefined ? '' : u / QTY);
const pct = (x) => (x === null || x === undefined || !Number.isFinite(x) ? '' : Math.round(x * 1000) / 10);
const name = (s, id) => entity(s, 'person', id)?.name || id;

export function workbookSheets(state, today = todayISO()) {
  const data = farmData(state, today);
  const t = moneyTotals(data);
  const cycles = [...data.cycles.values()].filter((C) => !C.cycle.archived);
  const farmName = (C) => entity(state, 'farm', C.cycle.farmId)?.name || '';

  const summary = [
    ['البند', 'المبلغ'],
    ['النقدية مع المدير (محسوبة)', L(t.cash)],
    ['لينا عند التجار وغيرهم', L(t.receivables)],
    ['علينا للموردين وغيرهم', L(t.payables)],
    ['أرصدة الشركاء الموجبة (علينا لهم)', L(t.partnersOwed)],
    ['أرصدة الشركاء السالبة (عليهم لنا)', L(t.partnersOwe)],
    ['نصيبي (المدير) في كل الدورات', L(t.mine)],
    ['تاريخ التصدير', today],
  ];

  const cyclesRows = [['المزرعة', 'الدورة', 'النوع', 'الحالة', 'البداية', 'الطيور الآن', 'العمر (يوم)', 'المبيعات', 'المصروفات', 'الصافي', 'التأسيس', 'النقدية', 'ليها عند التجار', 'عليها للموردين', 'الحصص الحالية']];
  for (const C of cycles) {
    const stakes = (C.currentShares?.stakes || []).map((s) => `${name(state, s.personId)} ${formatShare(s)}`).join(' | ');
    cyclesRows.push([farmName(C), C.cycle.name, CYCLE_KINDS[C.cycle.kind || 'layer'], CYCLE_STATUS[C.cycle.status || 'active'], C.cycle.startDate, C.birdsNow, C.ageDays, L(C.totals.sales), L(C.totals.expenses), L(C.totals.net), L(C.totals.establishment), L(C.cash.total), L(C.ar), L(C.ap), stakes]);
  }

  const partners = [['الشريك', 'المزرعة', 'الدورة', 'الحصة الحالية', 'دفع', 'استلم', 'نقل رصيد', 'نصيبه من النتيجة', 'الرصيد (له + / عليه −)']];
  for (const C of cycles)
    for (const P of C.people.values()) {
      if (!P.everStake && !P.paidIn && !P.paidOut) continue;
      partners.push([name(state, P.personId), farmName(C), C.cycle.name, P.share ? formatShare(P.share) : 'خرج', L(P.paidIn), L(P.paidOut), L(P.transIn - P.transOut), L(P.results), L(P.position)]);
    }

  const parties = [['الطرف', 'فواتير شراء آجل', 'سددنا', 'باقي علينا', 'فواتير بيع آجل', 'حصّلنا', 'باقي لينا', 'الصافي (لينا + / علينا −)']];
  for (const P of data.parties.values()) parties.push([name(state, P.personId), L(P.apTotal), L(P.paid), L(P.ap), L(P.arTotal), L(P.collected), L(P.ar), L(P.net)]);

  const months = [['الدورة', 'الشهر', 'المرحلة', 'مقفول', 'المبيعات', 'المصروفات', 'صافي التشغيل', 'صافي رأسمالي', 'أطباق مباعة', 'متوسط سعر الطبق', 'تكلفة الطبق', 'أطباق منتجة', 'نسبة الإنتاج %', 'النافق', 'الفرز', 'علف مستهلك (مسجل)', 'الطيور آخر الشهر']];
  for (const C of cycles)
    for (const r of C.monthList) {
      if (!r.count) continue;
      const k = monthKpis(r, { kg: C.feed.kg ?? 1000 });
      months.push([C.cycle.name, r.month, r.phase === 'regular' ? 'منتظم' : r.lay ? 'بشاير' : 'تأسيس', r.closed ? 'نعم' : '', L(r.sales), L(r.expenses), L(r.opNet), L(r.capNet), Qn(r.eggs.qty), L(k.eggAvg), L(k.costPerTray), Qn(r.producedTrays), pct(k.layRate), r.deaths, r.culls, Qn(r.feedLogged), r.birdsEnd]);
    }

  const cycleNames = new Map(listEntities(state, 'cycle', { archived: true }).map((c) => [c.id, c.name]));
  const invoiceOf = new Map(data.invoices.map((i) => [i.entryId, i]));
  const entries = [['التاريخ', 'على حساب شهر', 'النوع', 'البيان', 'الدورات', 'المبلغ', 'وارد/منصرف', 'الطرف/الشريك', 'آجل متبقي', 'ملاحظة', 'ملغى']];
  for (const e of state.entries.slice().sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0))) {
    const d = describeEntry(state, e);
    const where = e.allocs ? e.allocs.map((a) => `${cycleNames.get(a.cycleId) || a.cycleId}: ${a.amount / 100}`).join(' | ') : e.cycleId ? cycleNames.get(e.cycleId) || '' : '';
    const who = e.personId || e.partyId || e.fromId ? name(state, e.personId || e.partyId || e.fromId) : '';
    const inv = invoiceOf.get(e.id);
    entries.push([e.date, e.month || '', d.label, d.title, where, d.amount ? L(d.amount) : '', d.sign > 0 ? 'وارد' : d.sign < 0 ? 'منصرف' : '', who, inv ? L(inv.outstanding) : '', e.note || '', e.voided ? `ملغى: ${e.voided.reason}` : '']);
  }

  return [
    { name: 'الملخص', rows: summary },
    { name: 'الدورات', rows: cyclesRows },
    { name: 'الشركاء', rows: partners },
    { name: 'الآجل', rows: parties },
    { name: 'الشهور', rows: months },
    { name: 'الحركات', rows: entries },
  ];
}
