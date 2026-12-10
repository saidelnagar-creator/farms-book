// وحدة المزارع: الكيانات (مزرعة، دورة، بنود، أنواع بيض، تربية مشتركة)، أنواع القيود، التحقق، الوصف، الإقفال، التذكيرات.
import { entity, closedMonths } from '../../engine.js';
import { isShare, sumShares, isWhole, weightsOf } from '../../shares.js';
import { QTY, lineAmount, mulDiv } from '../../money.js';
import { addDays, addMonths, check, isDate, isMonth, nonEmpty, ymOf } from '../../util.js';
import { BREEDS, COUNT_ITEMS, CYCLE_KINDS, CYCLE_STATUS, DECISION_RULES, EGG_GRADES, EXPENSE_CATEGORIES, FEED_TYPES, PRODUCTS } from './config.js';
import { farmData, scopeOf } from './calc.js';
import { ME } from '../common.js';

const posInt = (x) => Number.isSafeInteger(x) && x > 0;
const nonNegInt = (x) => Number.isSafeInteger(x) && x >= 0;
const opt = (x) => x === undefined || x === null;
const personName = (s, id) => entity(s, 'person', id)?.name || '؟';
const cycleName = (s, id) => entity(s, 'cycle', id)?.name || '؟';
const money = (u) => (u / 100).toLocaleString('en-US', { maximumFractionDigits: 2 });
const qtyText = (u) => (u / QTY).toLocaleString('en-US', { maximumFractionDigits: 3 });

function cycleOf(s, id) {
  const c = entity(s, 'cycle', id);
  check(c, 'الدورة غير موجودة');
  return c;
}

// شهور مقفولة في دورة من شهر معيّن فصاعداً.
const closedFrom = (s, cycleId, month) => closedMonths(s, scopeOf(cycleId)).filter((m) => m >= month);

// هل الشخص شريك في الدورة (في أي نسخة حصص)؟
function everStake(s, cycleId, personId) {
  if (personId === ME) return true;
  for (const e of s.entries) if (!e.voided && e.kind === 'shares' && e.cycleId === cycleId && e.stakes.some((x) => x.personId === personId)) return true;
  return false;
}

// تقسيم القيد على الدورات: المجموع = المبلغ، والكميات (لو أكتر من سطر) مجموعها = كمية القيد.
function validateAllocs(s, e, { keys = ['qty'], allowPerson = false } = {}) {
  check(Array.isArray(e.allocs) && e.allocs.length > 0 && e.allocs.length <= 60, 'اختر الدورة (أو الدورات) اللي القيد عليها');
  const seen = new Set();
  let total = 0;
  for (const a of e.allocs) {
    const c = cycleOf(s, a.cycleId);
    check(nonNegInt(a.amount), `مبلغ ${c.name} غير صالح`);
    total += a.amount;
    if (!opt(a.personId)) {
      check(allowPerson, 'التحميل على شريك بعينه غير مسموح في هذا القيد');
      check(entity(s, 'person', a.personId), 'الشريك غير موجود');
    }
    const k = `${a.cycleId}|${a.personId || ''}`;
    check(!seen.has(k), `${c.name} مكررة في التقسيم`);
    seen.add(k);
  }
  check(total === e.amount, `مجموع التقسيم على الدورات (${money(total)}) لا يساوي المبلغ (${money(e.amount)})`);
  check(e.allocs.some((a) => a.amount > 0), 'المبلغ على الدورات صفر');
  if (e.allocs.length > 1)
    for (const key of keys) {
      if (!e[key]) continue;
      check(e.allocs.every((a) => nonNegInt(a[key])), 'أدخل الكمية لكل دورة في التقسيم');
      const q = e.allocs.reduce((x, a) => x + a[key], 0);
      check(q === e[key], `مجموع الكميات على الدورات (${qtyText(q)}) لا يساوي الكمية (${qtyText(e[key])})`);
    }
}

// الدفع: كاش، أو آجل/جزء لمورد أو تاجر (paid = المدفوع/المحصَّل وقتها).
function validateParty(s, e) {
  if (opt(e.partyId)) {
    check(opt(e.paid) || e.paid === e.amount, 'المدفوع لا يساوي المبلغ (اختر المورد/التاجر للآجل)');
    check(opt(e.due), 'ميعاد الاستحقاق للآجل فقط');
    return;
  }
  check(entity(s, 'person', e.partyId), 'المورد/التاجر غير موجود');
  check(nonNegInt(e.paid) && e.paid <= e.amount, 'المدفوع وقتها لازم يكون بين صفر والمبلغ');
  check(opt(e.due) || isDate(e.due), 'ميعاد الاستحقاق غير صالح');
}

// نوع العلف: لبند العلف فقط.
function validateFeedType(s, e) {
  if (opt(e.feedType)) return;
  check(e.category === 'feed', 'نوع العلف لبند العلف فقط');
  check(entity(s, 'feedType', e.feedType), 'نوع العلف غير موجود');
}

function validateQPA(e) {
  check(posInt(e.amount), 'المبلغ يجب أن يكون أكبر من صفر');
  if (!opt(e.qty)) check(nonNegInt(e.qty), 'الكمية غير صالحة');
  if (!opt(e.price)) check(nonNegInt(e.price), 'السعر غير صالح');
}

const moneyLocks = (s, e) => e.allocs.map((a) => ({ scope: scopeOf(a.cycleId), month: e.month || ymOf(e.date) }));
const cycleLock = (s, e) => [{ scope: scopeOf(e.cycleId), month: e.month || ymOf(e.date) }];

function cyclesText(s, e) {
  const names = [...new Set(e.allocs.map((a) => cycleName(s, a.cycleId)))];
  return names.length > 2 ? `${names.length} دورات` : names.join(' + ');
}

export default {
  id: 'farms',
  name: 'المزارع',
  entities: {
    farm: {
      label: 'مزرعة',
      validate: (s, x) => check(nonEmpty(x.name) && x.name.trim().length <= 80, 'اكتب اسم المزرعة'),
    },
    cycle: {
      label: 'دورة',
      validate: (s, x, prev) => {
        check(nonEmpty(x.name) && x.name.length <= 80, 'اكتب اسماً مميزاً للدورة (مثل: عنبر 2 - مايو 2026)');
        check(Object.keys(CYCLE_KINDS).includes(x.kind || 'layer'), 'نوع الدورة غير صالح');
        check(isDate(x.startDate), 'تاريخ بداية الدورة غير صالح');
        check(nonNegInt(x.birds || 0), 'عدد الطيور غير صالح');
        check(nonNegInt(x.ageDays || 0), 'عمر الطيور عند البداية غير صالح');
        check(!x.breed || BREEDS.includes(x.breed) || nonEmpty(x.breed), 'السلالة غير صالحة');
        check(!x.settleFrom || isMonth(x.settleFrom), 'شهر بداية التسوية غير صالح');
        check(!x.layStart || isDate(x.layStart), 'تاريخ البشاير غير صالح');
        check(!x.endDate || isDate(x.endDate), 'تاريخ نهاية الدورة غير صالح');
        check(!x.endDate || x.endDate >= x.startDate, 'تاريخ النهاية قبل البداية');
        check(Object.keys(CYCLE_STATUS).includes(x.status || 'active'), 'حالة الدورة غير صالحة');
        check(!x.farmId || entity(s, 'farm', x.farmId), 'المزرعة غير موجودة');
        if (prev) {
          const lm = (d) => (d ? ymOf(d) : null);
          for (const [a, b, msg] of [
            [prev.settleFrom, x.settleFrom, 'أول شهر منتظم'],
            [lm(prev.layStart), lm(x.layStart), 'شهر البشاير'],
            [prev.kind || 'layer', x.kind || 'layer', 'نوع الدورة'],
          ]) {
            if ((a || null) === (b || null)) continue;
            const lo = [a, b].filter((v) => v && /^\d{4}-\d{2}/.test(v)).sort()[0] || '0000-00';
            check(!closedFrom(s, x.id, lo).length, `لا يمكن تغيير ${msg} بعد إقفال شهور تتأثر به. افتح الشهور أولاً.`);
          }
          if (prev.startDate !== x.startDate || (prev.birds || 0) !== (x.birds || 0)) check(!closedFrom(s, x.id, '0000-00').length, 'لا يمكن تغيير تاريخ البداية أو عدد الطيور بعد إقفال شهور. افتحها أولاً.');
        }
      },
    },
    category: {
      label: 'بند مصروف',
      validate: (s, x) => check(nonEmpty(x.name), 'اكتب اسم البند'),
    },
    grade: {
      label: 'نوع بيض',
      validate: (s, x) => check(nonEmpty(x.name), 'اكتب اسم النوع'),
    },
    feedType: {
      label: 'نوع علف',
      validate: (s, x) => check(nonEmpty(x.name), 'اكتب اسم نوع العلف'),
    },
    // تربية مشتركة: دورات بطيورها في مكان واحد؛ المصروف عليها يتقسم بعدد طيور كل دورة وقت المصروف.
    batch: {
      label: 'تربية مشتركة',
      validate: (s, x) => {
        check(nonEmpty(x.name), 'اكتب اسم التربية المشتركة');
        check(Array.isArray(x.cycleIds) && x.cycleIds.length >= 2, 'اختر دورتين على الأقل');
        for (const id of x.cycleIds) cycleOf(s, id);
        check(new Set(x.cycleIds).size === x.cycleIds.length, 'دورة مكررة');
      },
    },
  },
  entries: {
    expense: {
      label: 'مصروف',
      locksOf: moneyLocks,
      validate: (s, e) => {
        check(entity(s, 'category', e.category), 'اختر بند المصروف');
        validateQPA(e);
        if (e.qty && e.price) check(lineAmount(e.qty, e.price) === e.amount, 'المبلغ لا يساوي الكمية × السعر');
        validateFeedType(s, e);
        validateAllocs(s, e, { allowPerson: true });
        validateParty(s, e);
      },
      describe: (s, e) => {
        const c = entity(s, 'category', e.category);
        const ft = e.feedType ? entity(s, 'feedType', e.feedType)?.name : '';
        const unitPrice = e.price || (e.qty ? mulDiv(e.amount, QTY, e.qty) : 0);
        const q = e.qty ? ` · ${[qtyText(e.qty), c?.unit].filter(Boolean).join(' ')}${unitPrice ? ` × ${money(unitPrice)}` : ''}` : '';
        return { title: `${c?.name || 'مصروف'}${ft ? ` ${ft}` : ''}${q}`, amount: e.amount, sign: -1, tag: 'expense', cycles: cyclesText(s, e) };
      },
    },
    sale: {
      label: 'بيع',
      locksOf: moneyLocks,
      validate: (s, e) => {
        check(PRODUCTS[e.product], 'اختر نوع البيع');
        validateQPA(e);
        if (e.product === 'eggs') {
          check(entity(s, 'grade', e.grade), 'اختر نوع البيض');
          check(posInt(e.qty) && posInt(e.price), 'أدخل عدد الأطباق وسعر الطبق');
          check(lineAmount(e.qty, e.price) === e.amount, 'المبلغ لا يساوي العدد × السعر');
        } else if (e.product === 'birds') {
          if (!opt(e.weight)) check(nonNegInt(e.weight), 'الوزن غير صالح');
          check(opt(e.per) || e.per === 'kg' || e.per === 'head', 'طريقة السعر غير صالحة');
          if (e.per === 'head') {
            if (e.qty && e.price) check(lineAmount(e.qty, e.price) === e.amount, 'المبلغ لا يساوي العدد × سعر الطائر');
          } else if (e.weight && e.price) check(lineAmount(e.weight, e.price) === e.amount, 'المبلغ لا يساوي الوزن × سعر الكيلو');
        } else if (e.qty && e.price) check(lineAmount(e.qty, e.price) === e.amount, 'المبلغ لا يساوي العدد × السعر');
        check(opt(e.culled) || (e.culled === true && e.product === 'birds' && posInt(e.qty)), 'علامة الفرز لبيع الطيور بالعدد فقط');
        validateAllocs(s, e, { keys: ['qty', 'weight'], allowPerson: true });
        validateParty(s, e);
      },
      describe: (s, e) => {
        let title = PRODUCTS[e.product]?.name || 'بيع';
        if (e.product === 'eggs') title = `بيض ${entity(s, 'grade', e.grade)?.name || ''} · ${qtyText(e.qty)} طبق × ${money(e.price)}`;
        else if (e.product === 'birds') title = `بيع ${e.culled ? 'فرزة' : 'طيور'}${e.qty ? ` · ${qtyText(e.qty)} طائر` : ''}${e.weight ? ` · ${qtyText(e.weight)} كجم` : ''}${e.per === 'head' && e.price ? ` × ${money(e.price)} للطائر` : ''}`;
        else if (e.qty && e.price) title += ` · ${qtyText(e.qty)} × ${money(e.price)}`;
        return { title, amount: e.amount, sign: 1, tag: 'sale', cycles: cyclesText(s, e) };
      },
    },
    // دفعة شريك: in = الشريك دفع للمدير، out = المدير سلّم الشريك. ممكن تتقسم على أكثر من دورة.
    payment: {
      label: 'دفعة شريك',
      validate: (s, e) => {
        check(entity(s, 'person', e.personId), 'اختر الشريك');
        check(e.dir === 'in' || e.dir === 'out', 'اختر: دفع أو استلم');
        check(posInt(e.amount), 'المبلغ يجب أن يكون أكبر من صفر');
        validateAllocs(s, e, { keys: [] });
        for (const a of e.allocs) check(everStake(s, a.cycleId, e.personId), `${personName(s, e.personId)} ليس شريكاً في ${cycleName(s, a.cycleId)} — أضفه في حصص الدورة أولاً`);
      },
      describe: (s, e) => ({ title: e.dir === 'in' ? `${personName(s, e.personId)} دفع` : `${personName(s, e.personId)} استلم`, amount: e.amount, sign: e.dir === 'in' ? 1 : -1, tag: 'payment', cycles: cyclesText(s, e) }),
    },
    // نقل رصيد بين شريكين في دورة (مع بيع حصة): الفلوس بينهم بره الدفتر، والدفتر ينقل رصيد البائع للمشتري.
    transfer: {
      label: 'نقل رصيد بين شريكين',
      validate: (s, e) => {
        cycleOf(s, e.cycleId);
        check(entity(s, 'person', e.fromId) && entity(s, 'person', e.toId), 'اختر الشريكين');
        check(e.fromId !== e.toId, 'نفس الشخص');
        check(posInt(e.amount), 'المبلغ يجب أن يكون أكبر من صفر');
      },
      describe: (s, e) => ({ title: `نقل رصيد من ${personName(s, e.fromId)} إلى ${personName(s, e.toId)}`, amount: e.amount, sign: 0, tag: 'setup', cycles: cycleName(s, e.cycleId) }),
    },
    shares: {
      label: 'حصص الشركاء',
      validate: (s, e) => {
        cycleOf(s, e.cycleId);
        check(isDate(e.from), 'اختر التاريخ الذي تسري منه الحصص');
        check(Array.isArray(e.stakes) && e.stakes.length > 0 && e.stakes.length <= 200, 'أضف الشركاء');
        const ids = new Set();
        for (const st of e.stakes) {
          check(entity(s, 'person', st.personId), 'شريك غير موجود');
          check(!ids.has(st.personId), `${personName(s, st.personId)} مكرر`);
          ids.add(st.personId);
          check(isShare(st) && st.den <= DECISION_RULES.shareMaxDen, `حصة ${personName(s, st.personId)} غير صالحة`);
        }
        const w = weightsOf(e.stakes);
        check(w.every(Number.isSafeInteger) && w.reduce((a, b) => a + b, 0) <= Number.MAX_SAFE_INTEGER, 'الكسور معقدة جداً — اكتب النسب بشكل أبسط');
        const total = sumShares(e.stakes);
        check(isWhole(total), `مجموع الحصص ${((total.num * 100) / total.den).toFixed(2)}% — لازم يساوي 100% بالضبط (استخدم كسوراً مثل 1/3 بدل 33.33)`);
        const closed = closedFrom(s, e.cycleId, ymOf(e.from));
        check(!closed.length, `لا يمكن تغيير الحصص من ${e.from} لأن شهر ${closed[0]} مقفول`);
      },
      validateVoid: (s, e) => {
        const closed = closedFrom(s, e.cycleId, ymOf(e.from));
        check(!closed.length, `لا يمكن إلغاء الحصص لأن شهر ${closed[0]} مقفول`);
      },
      describe: (s, e) => ({ title: `حصص الشركاء من ${e.from}`, amount: 0, sign: 0, tag: 'setup', cycles: cycleName(s, e.cycleId) }),
    },
    flock: {
      label: 'إضافة/خصم طيور',
      locksOf: cycleLock,
      validate: (s, e) => {
        cycleOf(s, e.cycleId);
        check(Number.isSafeInteger(e.count) && e.count !== 0, 'عدد الطيور غير صالح');
      },
      describe: (s, e) => ({ title: e.count > 0 ? `إضافة ${e.count.toLocaleString('en-US')} طائر` : `خصم ${(-e.count).toLocaleString('en-US')} طائر`, amount: 0, sign: 0, tag: 'log', cycles: cycleName(s, e.cycleId) }),
    },
    // تسجيل يومي/أسبوعي: الإنتاج بالأطباق، النافق، العلف المستهلك (بوحدة بند العلف)، متوسط الوزن (جرام) للتسمين.
    log: {
      label: 'إنتاج ونافق',
      locksOf: cycleLock,
      validate: (s, e) => {
        cycleOf(s, e.cycleId);
        for (const k of ['deaths', 'culls', 'trays', 'feed', 'weight']) check(opt(e[k]) || nonNegInt(e[k]), 'رقم غير صالح');
        check(opt(e.days) || (Number.isInteger(e.days) && e.days >= 1 && e.days <= 31), 'عدد الأيام اللي يغطيها التسجيل من 1 إلى 31');
        // الإنتاج بأنواع البيض (اختياري): مجموعها = إجمالي الإنتاج.
        if (!opt(e.grades)) {
          check(typeof e.grades === 'object' && !Array.isArray(e.grades), 'الإنتاج بالأنواع غير صالح');
          let t = 0;
          for (const [g, q] of Object.entries(e.grades)) {
            check(entity(s, 'grade', g), 'نوع البيض غير موجود');
            check(nonNegInt(q), 'إنتاج النوع غير صالح');
            t += q;
          }
          check(t === (e.trays || 0), 'مجموع الأنواع لا يساوي إجمالي الإنتاج');
        }
        if (!opt(e.feedType)) check(e.feed > 0 && entity(s, 'feedType', e.feedType), 'نوع العلف غير موجود');
        check(e.deaths || e.culls || e.trays || e.feed || e.weight || nonEmpty(e.note), 'أدخل الإنتاج أو النافق أو الفرز أو العلف أو ملاحظة');
      },
      describe: (s, e) => {
        const unit = entity(s, 'category', 'feed')?.unit || '';
        const ft = e.feedType ? entity(s, 'feedType', e.feedType)?.name : '';
        const parts = [e.days > 1 ? `${e.days} أيام` : '', e.trays ? `إنتاج ${qtyText(e.trays)} طبق` : '', e.deaths ? `نافق ${e.deaths}` : '', e.culls ? `فرز ${e.culls}` : '', e.feed ? `علف${ft ? ` ${ft}` : ''} ${qtyText(e.feed)} ${unit}` : '', e.weight ? `وزن ${e.weight} جم` : ''].filter(Boolean);
        return { title: parts.join(' · ') || e.note || 'تسجيل', amount: 0, sign: 0, tag: 'log', cycles: cycleName(s, e.cycleId) };
      },
    },
    count: {
      label: 'جرد',
      validate: (s, e) => {
        check(COUNT_ITEMS.includes(e.item), 'نوع الجرد غير صالح');
        if (e.item === 'cash') check(Number.isSafeInteger(e.amount), 'المبلغ غير صالح');
        else {
          cycleOf(s, e.cycleId);
          check(nonNegInt(e.qty), e.item === 'birds' ? 'العدد غير صالح' : 'الكمية غير صالحة');
        }
      },
      describe: (s, e) => {
        const unit = entity(s, 'category', 'feed')?.unit || '';
        const title = e.item === 'birds' ? `جرد الطيور: ${qtyText(e.qty)} طائر` : e.item === 'feed' ? `جرد العلف: ${qtyText(e.qty)} ${unit}` : `جرد النقدية مع المدير: ${money(e.amount)}`;
        return { title, amount: 0, sign: 0, tag: 'count', cycles: e.cycleId ? cycleName(s, e.cycleId) : '' };
      },
    },
    // سداد لمورد (out) أو تحصيل من تاجر (in): يغطي أقدم فاتورة آجلة أولاً.
    'party.pay': {
      label: 'سداد/تحصيل آجل',
      validate: (s, e) => {
        check(entity(s, 'person', e.partyId), 'اختر المورد أو التاجر');
        check(e.dir === 'in' || e.dir === 'out', 'اختر: سداد أو تحصيل');
        check(posInt(e.amount), 'المبلغ يجب أن يكون أكبر من صفر');
      },
      describe: (s, e) => ({ title: e.dir === 'out' ? `سداد لـ ${personName(s, e.partyId)}` : `تحصيل من ${personName(s, e.partyId)}`, amount: e.amount, sign: e.dir === 'in' ? 1 : -1, tag: 'party', cycles: '' }),
    },
  },
  seeds: () => [...EXPENSE_CATEGORIES.map((c) => ['category', c]), ...EGG_GRADES.map((g) => ['grade', g]), ...FEED_TYPES.map((f) => ['feedType', f])],

  // تذكيرات: شهور انتهت ولم تُقفل، والآجل المستحق أو المتأخر.
  reminders(state, today) {
    const out = [];
    const data = farmData(state, today);
    const lastDone = addMonths(ymOf(today), -1);
    for (const C of data.cycles.values()) {
      const c = C.cycle;
      if ((c.status || 'active') !== 'active' || c.archived) continue;
      const open = C.monthList.filter((r) => r.month <= lastDone && r.count && !r.closed).map((r) => r.month);
      if (!open.length) continue;
      const due = `${addMonths(open[0], 1)}-10`;
      out.push({ id: `close-${c.id}-${open[0]}`, due, title: open.length === 1 ? `تحاسب وإقفال شهر ${open[0]} — ${c.name}` : `${open.length} شهور مفتوحة في ${c.name} (أقدمها ${open[0]})`, level: due < today ? 'overdue' : due === today ? 'today' : 'upcoming', href: `#/cycle/${c.id}/months` });
    }
    const soon = addDays(today, DECISION_RULES.dueSoonDays);
    for (const inv of data.invoices) {
      if (!inv.due || inv.outstanding <= 0 || inv.due > soon) continue;
      const who = personName(state, inv.partyId);
      out.push({ id: `due-${inv.entryId}`, due: inv.due, title: inv.dir === 'ap' ? `سداد ${money(inv.outstanding)} لـ ${who}` : `تحصيل ${money(inv.outstanding)} من ${who}`, level: inv.due < today ? 'overdue' : inv.due === today ? 'today' : 'upcoming', href: `#/party/${inv.partyId}` });
    }
    return out;
  },
};
