// عمليات جاهزة تولّد قيوداً عادية (دوال خالصة): التقسيم على الدورات، اقتراح تقسيم دفعة شريك،
// دخول شريك بطيور، خروج شريك، بيع حصة، والرصيد الافتتاحي لدورة شغالة من الدفتر الورقي.
// الواجهة تعرض النتيجة للمراجعة ثم تحفظها ككتلة واحدة (book.addEntries).
import { entity } from '../../engine.js';
import { splitByWeights } from '../../money.js';
import { cmp, todayISO, ymOf } from '../../util.js';
import { ME } from '../common.js';
import { computeAll, farmData } from './calc.js';
import { effectiveDate, joinByBirds, removeStake, sellStake, sharesAt, splitAmount } from './shares-math.js';

// تقسيم مبلغ (وكمية اختيارية) على دورات بعدد طيور كل دورة في تاريخ.
// عدد الطيور في تاريخ لا يعتمد على «النهارده»، فنستخدم حساب اليوم المحفوظ بدل إعادة حساب كل الدورات لتاريخ آخر.
export function allocsByBirds(state, cycleIds, date, amount, qty = null) {
  const data = farmData(state);
  const birds = cycleIds.map((id) => data.cycles.get(id)?.birdsAt(date) || 0);
  if (!birds.some((b) => b > 0)) throw new Error('لا يوجد عدد طيور لهذه الدورات في هذا التاريخ — قسّم بالكمية أو بمبالغ يدوية');
  const amounts = splitAmount(amount, birds);
  const qtys = qty ? splitAmount(qty, birds) : null;
  return cycleIds.map((cycleId, i) => ({ cycleId, amount: amounts[i], ...(qtys ? { qty: qtys[i] } : {}), birds: birds[i] }));
}

// تقسيم بالكميات: المبلغ بنسبة كمية كل دورة.
export function allocsByQty(amount, rows) {
  const amounts = splitAmount(amount, rows.map((r) => r.qty));
  return rows.map((r, i) => ({ cycleId: r.cycleId, amount: amounts[i], qty: r.qty }));
}

// اقتراح تقسيم دفعة شريك على دوراته:
//  • استلام (out): من الدورات اللي رصيده فيها موجب، الأكبر أولاً، والزيادة على الأكبر رصيداً.
//  • دفع (in): للدورات اللي رصيده فيها سالب أولاً، والباقي لأحدث دورة شغالة هو شريك فيها.
export function suggestPaymentAllocs(state, personId, dir, amount, today) {
  const data = farmData(state, today);
  const mine = [];
  for (const C of data.cycles.values()) {
    const P = C.people.get(personId);
    if (!P || (!P.everStake && personId !== ME)) continue;
    mine.push({ cycleId: C.id, position: P.position, active: (C.cycle.status || 'active') === 'active' && !C.cycle.archived, current: !!P.share, start: C.cycle.startDate });
  }
  if (!mine.length) return [];
  const out = new Map();
  let left = amount;
  const take = (id, v) => {
    if (v <= 0) return;
    out.set(id, (out.get(id) || 0) + v);
    left -= v;
  };
  if (dir === 'out') {
    for (const r of mine.filter((x) => x.position > 0).sort((a, b) => b.position - a.position)) take(r.cycleId, Math.min(left, r.position));
    if (left > 0) take((mine.slice().sort((a, b) => b.position - a.position)[0] || mine[0]).cycleId, left);
  } else {
    for (const r of mine.filter((x) => x.position < 0).sort((a, b) => a.position - b.position)) take(r.cycleId, Math.min(left, -r.position));
    if (left > 0) {
      const best = mine.filter((x) => x.active && x.current).sort((a, b) => cmp(b.start, a.start))[0] || mine.filter((x) => x.active)[0] || mine[0];
      take(best.cycleId, left);
    }
  }
  return [...out.entries()].map(([cycleId, a]) => ({ cycleId, amount: a }));
}

// محاكاة: الحسابات لو أُضيفت قيود (دون حفظ). keep: فلتر للقيود الموجودة.
function simulate(state, extra = [], keep = () => true) {
  const added = extra.map((e, i) => ({ ...e, id: `__sim${i}`, ts: '9999-12-31T00:00:00.000Z', voided: null }));
  return computeAll({ ...state, entries: [...state.entries.filter(keep), ...added], version: -1 }, todayISO());
}
const posIn = (d, cycleId, personId) => d.cycles.get(cycleId)?.people.get(personId)?.position || 0;

const currentStakes = (state, cycleId, date) => {
  const C = farmData(state).cycles.get(cycleId); // الحصص في تاريخ لا تعتمد على «النهارده»
  if (!C) throw new Error('الدورة غير موجودة');
  const st = sharesAt(C.shares, date);
  return { C, stakes: st ? st.stakes.map((s) => ({ personId: s.personId, num: s.num, den: s.den })) : [] };
};

// دخول شريك بطيور (أو زيادة حصة شريك موجود بطيور): نسبته = طيوره ÷ الإجمالي بعد دخوله.
//  mode 'inkind': الطيور طيوره هو (العدد بس، قيمتها لا تدخل الحسابات).
//  mode 'cash': المدير اشترى الطيور على حساب الشريك: مصروف «كتاكيت/شراء طيور» محمّل عليه + دفعته (اختياري).
export function joinPartnerEntries(state, { cycleId, personId, date, birds, mode = 'inkind', cost = 0, paid = 0, note = '' }) {
  const { C, stakes } = currentStakes(state, cycleId, date);
  const before = C.birdsAt(date);
  if (!stakes.length) throw new Error('حدد حصص الدورة الحالية أولاً');
  const next = joinByBirds(stakes, before, birds, personId);
  const list = [
    { kind: 'flock', cycleId, date, count: birds, note: note || `دخول ${entity(state, 'person', personId)?.name || ''} بـ ${birds} طائر` },
    { kind: 'shares', cycleId, date, from: date, stakes: next, note: `بعد إضافة ${birds} طائر على ${before}` },
  ];
  if (mode === 'cash') {
    if (cost > 0) list.push({ kind: 'expense', category: 'chicks', date, qty: birds * 1000, amount: cost, allocs: [{ cycleId, amount: cost, personId }], note: 'طيور الشريك الداخل (على حسابه)' });
    if (paid > 0) list.push({ kind: 'payment', personId, dir: 'in', amount: paid, date, allocs: [{ cycleId, amount: paid }] });
  }
  return { entries: list, before, after: before + birds, stakes: next };
}

// خروج شريك من تاريخ: حصته تتوزع على الباقين بنسبهم، ويستلم رصيده (أو يدفع ما عليه).
export function exitPartnerEntries(state, { cycleId, personId, date, settle = null }) {
  const { C, stakes } = currentStakes(state, cycleId, date);
  if (!stakes.some((s) => s.personId === personId)) throw new Error('ليس شريكاً حالياً في الدورة');
  const next = removeStake(stakes, personId);
  const sharesEntry = { kind: 'shares', cycleId, date, from: date, stakes: next, note: `خروج ${entity(state, 'person', personId)?.name || ''}` };
  // رصيده بعد تطبيق حصص الخروج (القيود من تاريخ الخروج تتوزع على الباقيين).
  const position = posIn(simulate(state, [sharesEntry]), cycleId, personId);
  const amount = settle ?? position;
  const list = [sharesEntry];
  if (amount > 0) list.push({ kind: 'payment', personId, dir: 'out', amount, date, allocs: [{ cycleId, amount }], note: 'تصفية حساب عند الخروج' });
  else if (amount < 0) list.push({ kind: 'payment', personId, dir: 'in', amount: -amount, date, allocs: [{ cycleId, amount: -amount }], note: 'تصفية حساب عند الخروج' });
  return { entries: list, stakes: next, position };
}

// بيع حصة (أو جزء منها) لشريك آخر: الفلوس بين الاتنين بره الدفتر؛ الدفتر ينقل نفس النسبة من رصيد البائع للمشتري.
export function sellStakeEntries(state, { cycleId, fromId, toId, date, part, move = null }) {
  const { stakes } = currentStakes(state, cycleId, date);
  const next = sellStake(stakes, fromId, toId, part);
  // رصيد البائع حتى يوم البيع (بدون القيود من تاريخ البيع): الجزء المباع منه يروح للمشتري.
  const before = (e) => e.kind === 'shares' || (e.allocs ? effectiveDate(e) : e.date) < date || e.cycleId !== cycleId && !e.allocs?.some((a) => a.cycleId === cycleId);
  const pos = posIn(simulate(state, [], before), cycleId, fromId);
  const suggested = pos > 0 ? Math.round((pos * part.num) / part.den) : 0;
  const amount = move ?? suggested;
  const list = [{ kind: 'shares', cycleId, date, from: date, stakes: next, note: 'بيع حصة' }];
  if (amount > 0) list.push({ kind: 'transfer', cycleId, fromId, toId, amount, date, note: 'رصيد الحصة المباعة' });
  return { entries: list, stakes: next, suggested };
}

// رصيد افتتاحي لدورة شغالة (من الدفتر الورقي): المصروفات والمبيعات حتى تاريخ البداية في التطبيق كقيد واحد لكل منهما
// (رأسمالي، لا يدخل ربح الشهر)، ودفعات واستلام كل شريك، وعدد الطيور الحالي.
export function openingEntries(state, { cycleId, date, expenses = 0, sales = 0, partners = [], birds = null }) {
  const list = [];
  const month = ymOf(date);
  if (expenses > 0) list.push({ kind: 'expense', category: 'opening', date, month, amount: expenses, capital: true, allocs: [{ cycleId, amount: expenses }], note: 'إجمالي المصروفات قبل التسجيل في التطبيق' });
  if (sales > 0) list.push({ kind: 'sale', product: 'opening', date, month, amount: sales, capital: true, allocs: [{ cycleId, amount: sales }], note: 'إجمالي المبيعات قبل التسجيل في التطبيق' });
  for (const p of partners) {
    if (p.paid > 0) list.push({ kind: 'payment', personId: p.personId, dir: 'in', amount: p.paid, date, allocs: [{ cycleId, amount: p.paid }], note: 'إجمالي ما دفعه قبل التسجيل في التطبيق' });
    if (p.received > 0) list.push({ kind: 'payment', personId: p.personId, dir: 'out', amount: p.received, date, allocs: [{ cycleId, amount: p.received }], note: 'إجمالي ما استلمه قبل التسجيل في التطبيق' });
  }
  if (birds !== null && birds >= 0) list.push({ kind: 'count', item: 'birds', cycleId, date, qty: birds * 1000, note: 'عدد الطيور عند بداية التسجيل' });
  return list;
}

// تقسيم مبلغ على سطور بمبالغ يدوية جزئية: السطور الفاضية تاخد الباقي بالتساوي.
export function fillRemainder(amount, given) {
  const fixed = given.reduce((a, g) => a + (g ?? 0), 0);
  const blanks = given.map((g, i) => (g === null || g === undefined ? i : -1)).filter((i) => i >= 0);
  if (!blanks.length) return given;
  const rest = splitByWeights(amount - fixed, blanks.map(() => 1));
  const out = given.slice();
  blanks.forEach((i, k) => (out[i] = rest[k]));
  return out;
}
