// حساب الحصص (كسور صحيحة) والتقسيم على الدورات — دوال خالصة.
//  • الحصص تسري من تاريخ محدد (from)، والقيد يتوزع بالحصص السارية في «تاريخه المعتبر».
//  • دخول شريك بطيور: نسبته = طيوره ÷ (الطيور الموجودة + طيوره)، والباقون تتصغّر نسبهم بنفس النسبة.
//  • خروج شريك: نصيبه يتوزع على الباقين بنسبهم. بيع حصة: جزء من حصة البائع ينتقل للمشتري.
import { cmp, lastDayOf, ymOf } from '../../util.js';
import { reduce, sumShares, weightsOf } from '../../shares.js';
import { splitByWeights } from '../../money.js';
import { DECISION_RULES } from './config.js';

const gcd = (a, b) => {
  a = a < 0n ? -a : a;
  b = b < 0n ? -b : b;
  while (b) [a, b] = [b, a % b];
  return a || 1n;
};

// التاريخ المعتبر للقيد: التاريخ الفعلي إن وقع داخل شهر الحساب، وإلا أقرب يوم منه
// (قيد متأخر على حساب شهر سابق يتوزع بحصص ذلك الشهر كأنه صُرف وقتها).
export function effectiveDate(e) {
  if (!e.month || ymOf(e.date) === e.month) return e.date;
  return e.date > e.month ? lastDayOf(e.month) : `${e.month}-01`;
}

// قائمة الحصص مرتبة: بتاريخ السريان ثم وقت التسجيل.
export const sortShares = (list) => list.slice().sort((a, b) => cmp(a.from, b.from) || cmp(a.ts || '', b.ts || ''));

// الحصص السارية في تاريخ (أو أقدم نسخة إن كان التاريخ قبلها كلها).
export function sharesAt(sorted, date) {
  let cur = null;
  for (const s of sorted) if (s.from <= date) cur = s;
  return cur || sorted[0] || null;
}

// تقسيم مبلغ (موجب أو سالب) على حصص: [{personId, amount}] ومجموعها = المبلغ.
export function splitByStakes(amount, stakes) {
  if (!stakes || !stakes.length) return [];
  const parts = splitByWeights(amount, weightsOf(stakes));
  return stakes.map((s, i) => ({ personId: s.personId, amount: parts[i] }));
}

// كسر مختصر من BigInt.
function frac(num, den) {
  const g = gcd(num, den);
  return { num: num / g, den: den / g };
}

// تقريب مجموعة كسور مجموعها 1 لمقام ثابت (جزء من مليون) مع حفظ المجموع = 1 بالضبط.
function roundStakes(stakes, D = 1000000) {
  const exact = stakes.map((s) => (s.num * D) / s.den);
  const parts = exact.map((x) => Math.max(1, Math.round(x)));
  let diff = D - parts.reduce((a, b) => a + b, 0);
  const order = exact.map((x, i) => i).sort((a, b) => exact[b] - exact[a]);
  for (let k = 0; diff !== 0 && k < order.length * 4; k++) {
    const i = order[k % order.length];
    const step = diff > 0 ? 1 : -1;
    if (parts[i] + step >= 1) {
      parts[i] += step;
      diff -= step;
    }
  }
  return stakes.map((s, i) => ({ ...s, ...reduce(parts[i], D) }));
}

// يضمن أن الكسور تبقى بأعداد صحيحة آمنة (وإلا تقريب لجزء من مليون مع حفظ المجموع).
export function normalizeStakes(stakes) {
  const clean = stakes.filter((s) => s.num > 0);
  const safe = clean.every((s) => s.den <= DECISION_RULES.shareMaxDen) && weightsOf(clean).every((w) => Number.isSafeInteger(w)) && weightsOf(clean).reduce((a, b) => a + b, 0) <= Number.MAX_SAFE_INTEGER;
  return safe ? clean : roundStakes(clean);
}

// مقياس كسر × كسر (BigInt) ثم اختصار.
function mulFrac(a, b) {
  return frac(BigInt(a.num) * BigInt(b.num), BigInt(a.den) * BigInt(b.den));
}
const toNum = (f) => ({ num: Number(f.num), den: Number(f.den) });

// دخول شريك (أو زيادة حصته) بطيور: الموجودون × B/(B+j) والداخل يأخذ j/(B+j) زيادة على حصته إن كانت له.
export function joinByBirds(stakes, currentBirds, joinBirds, personId) {
  if (!(currentBirds > 0) || !(joinBirds > 0)) throw new Error('عدد الطيور غير صالح');
  const total = BigInt(currentBirds + joinBirds);
  const keep = { num: BigInt(currentBirds), den: total };
  const out = [];
  let mine = frac(BigInt(joinBirds), total);
  for (const s of stakes) {
    const scaled = mulFrac({ num: BigInt(s.num), den: BigInt(s.den) }, keep);
    if (s.personId === personId) mine = frac(mine.num * scaled.den + scaled.num * mine.den, mine.den * scaled.den);
    else out.push({ personId: s.personId, ...toNum(scaled) });
  }
  out.push({ personId, ...toNum(mine) });
  return normalizeStakes(out);
}

// خروج شريك: حصته تتوزع على الباقين بنسبهم.
export function removeStake(stakes, personId) {
  const rest = stakes.filter((s) => s.personId !== personId);
  if (!rest.length) throw new Error('لا يمكن خروج آخر شريك');
  const total = sumShares(rest);
  return normalizeStakes(rest.map((s) => ({ personId: s.personId, ...toNum(frac(BigInt(s.num) * BigInt(total.den), BigInt(s.den) * BigInt(total.num))) })));
}

// بيع جزء (part: كسر من حصة البائع، 1 = كلها) من حصة شريك لآخر.
export function sellStake(stakes, fromId, toId, part) {
  const seller = stakes.find((s) => s.personId === fromId);
  if (!seller) throw new Error('البائع ليس شريكاً في الدورة');
  if (fromId === toId) throw new Error('البائع والمشتري نفس الشخص');
  const moved = mulFrac({ num: BigInt(seller.num), den: BigInt(seller.den) }, { num: BigInt(part.num), den: BigInt(part.den) });
  const out = [];
  let buyerDone = false;
  for (const s of stakes) {
    const f = { num: BigInt(s.num), den: BigInt(s.den) };
    if (s.personId === fromId) {
      const left = frac(f.num * moved.den - moved.num * f.den, f.den * moved.den);
      if (left.num > 0n) out.push({ personId: s.personId, ...toNum(left) });
    } else if (s.personId === toId) {
      out.push({ personId: s.personId, ...toNum(frac(f.num * moved.den + moved.num * f.den, f.den * moved.den)) });
      buyerDone = true;
    } else out.push({ ...s });
  }
  if (!buyerDone) out.push({ personId: toId, ...toNum(moved) });
  return normalizeStakes(out);
}

// تقسيم مبلغ بأوزان (عدد طيور، كميات…) على عناصر: يعيد مبالغ مجموعها = المبلغ.
export function splitAmount(amount, weights) {
  if (!weights.some((w) => w > 0)) throw new Error('لا توجد أوزان للتقسيم (أدخل الكميات أو عدد الطيور)');
  return splitByWeights(amount, weights.map((w) => Math.max(0, Math.round(w))));
}
