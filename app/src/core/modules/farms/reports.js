// تقارير وبحث الحركات — دوال خالصة من الحالة (لا DOM ولا تخزين):
//  • searchEntries: بحث بالنص (البيان، البند، الدورة، الطرف، الملاحظة، التاريخ) + فلاتر (النوع، الدورة، المزرعة، البند،
//    المنتج، نوع العلف، الطرف/الشريك، الفترة، الحالة، الآجل) مع إجمالي الوارد والمنصرف.
//  • partyActivity: كل تعاملات مورد/تاجر (كاش وآجل): الكميات ومتوسط السعر لكل بند/منتج، والإجماليات.
// الفهرس النصي يُبنى مرة لكل نسخة من الحالة (state.version) فالبحث أثناء الكتابة لا يعيد وصف كل القيود.
import { describeEntry, entity } from '../../engine.js';
import { QTY, mulDiv } from '../../money.js';
import { cmp } from '../../util.js';

// توحيد الكتابة العربية للبحث: الهمزات، التاء المربوطة، الألف المقصورة، التشكيل، الأرقام الهندية، وفواصل الآلاف.
const AR_MAP = { أ: 'ا', إ: 'ا', آ: 'ا', ٱ: 'ا', ة: 'ه', ى: 'ي', ؤ: 'و', ئ: 'ي', '٫': '.' };
for (let i = 0; i < 10; i++) AR_MAP[String.fromCharCode(0x0660 + i)] = AR_MAP[String.fromCharCode(0x06f0 + i)] = String(i);
export function normalizeAr(s) {
  return String(s ?? '')
    .toLowerCase()
    .replace(/[\u064B-\u065F\u0670\u0640٬،,]/g, '')
    .replace(/[أإآٱةىؤئ٫٠-٩۰-۹]/g, (c) => AR_MAP[c])
    .replace(/\s+/g, ' ')
    .trim();
}

// مجموعات أنواع القيود في الفلتر.
export const KIND_GROUPS = {
  expense: ['expense'],
  sale: ['sale'],
  payment: ['payment'],
  party: ['party.pay'],
  log: ['log', 'flock', 'count'],
  setup: ['shares', 'transfer'],
};

// اتجاه القيد في الإجماليات (نفس sign في وصف القيد، بدون كلفة الوصف): وارد +1، منصرف −1، غير مالي 0.
export function signOf(e) {
  if (e.kind === 'sale') return 1;
  if (e.kind === 'expense') return -1;
  if (e.kind === 'payment' || e.kind === 'party.pay') return e.dir === 'in' ? 1 : -1;
  return 0;
}

const peopleOf = (e) => [e.personId, e.partyId, e.fromId, e.toId, ...(e.allocs || []).map((a) => a.personId)].filter(Boolean);
const cyclesOf = (e) => (e.allocs ? e.allocs.map((a) => a.cycleId) : e.cycleId ? [e.cycleId] : []);

// فهرس لكل نسخة من الحالة: حقائق الفلترة (رخيصة) تُبنى أول مرة، والنص الموحّد (يحتاج وصف القيد) أول بحث بنص بس.
const indexMemo = new WeakMap();
function indexOf(state) {
  let m = indexMemo.get(state);
  if (m && m.version === state.version) return m;
  const farmOf = new Map([...(state.entities.get('cycle')?.values() || [])].map((c) => [c.id, c.farmId]));
  const rows = state.entries.map((e) => {
    const cycles = cyclesOf(e);
    return { e, sign: signOf(e), cycles: new Set(cycles), farms: new Set(cycles.map((id) => farmOf.get(id)).filter(Boolean)), people: new Set(peopleOf(e)), text: null };
  });
  m = { version: state.version, rows, texts: false };
  indexMemo.set(state, m);
  return m;
}

// نص البحث لكل قيد محفوظ بمعرّفه (القيد لا يتغير)، ويتمسح كله لو اسم اتغير أو اتضاف (شخص، دورة، بند…).
const TEXT_KINDS = ['person', 'cycle', 'farm', 'category', 'feedType', 'grade'];
const textCache = { sig: null, byId: new Map() };
function namesSig(state) {
  const parts = [];
  for (const kind of TEXT_KINDS) for (const x of state.entities.get(kind)?.values() || []) parts.push(`${kind}:${x.id}=${x.name}`, x.unit || '');
  return parts.join('\u0001');
}

function withText(state, m) {
  if (m.texts) return m.rows;
  const sig = namesSig(state);
  if (textCache.sig !== sig) {
    textCache.sig = sig;
    textCache.byId.clear();
  }
  const name = (kind, id) => entity(state, kind, id)?.name || '';
  for (const r of m.rows) {
    const e = r.e;
    let text = textCache.byId.get(e.id);
    if (text === undefined) {
      const d = describeEntry(state, e);
      const words = [d.label, d.title, d.cycles, ...[...r.cycles].map((id) => name('cycle', id)), ...[...r.farms].map((id) => name('farm', id)), ...[...r.people].map((id) => name('person', id)), e.category ? name('category', e.category) : '', e.feedType ? name('feedType', e.feedType) : '', e.grade ? name('grade', e.grade) : '', e.note, e.date, e.month, e.amount ? String(e.amount / 100) : ''];
      text = normalizeAr(words.filter(Boolean).join(' '));
      textCache.byId.set(e.id, text);
    }
    r.text = text;
  }
  m.texts = true;
  return m.rows;
}

// تجهيز نص البحث مقدماً (وقت فراغ الواجهة) فأول حرف يتكتب يرد فوراً.
export const warmSearch = (state) => void withText(state, indexOf(state));

// نصيب دورة (أو مزرعة) من مبلغ القيد المقسوم.
function amountIn(e, { cycleId, farmCycles }) {
  if (!e.allocs || (!cycleId && !farmCycles)) return e.amount || 0;
  let n = 0;
  for (const a of e.allocs) if ((cycleId && a.cycleId === cycleId) || (farmCycles && farmCycles.has(a.cycleId))) n += a.amount;
  return n;
}

// الفلاتر: { q, group, cycleId, farmId, category, product, feedType, personId, from, to, status: active|voided|all, credit }
export function searchEntries(state, f = {}) {
  const tokens = normalizeAr(f.q).split(' ').filter(Boolean);
  const kinds = f.group ? KIND_GROUPS[f.group] || [f.group] : null;
  const status = f.status || 'all';
  const farmCycles = f.farmId ? new Set([...(state.entities.get('cycle')?.values() || [])].filter((c) => c.farmId === f.farmId).map((c) => c.id)) : null;
  const m = indexOf(state);
  const rows = tokens.length ? withText(state, m) : m.rows;
  const out = [];
  let inSum = 0;
  let outSum = 0;
  for (const r of rows) {
    const e = r.e;
    if (status === 'active' && e.voided) continue;
    if (status === 'voided' && !e.voided) continue;
    if (kinds && !kinds.includes(e.kind)) continue;
    if (f.cycleId && !r.cycles.has(f.cycleId)) continue;
    if (f.farmId && !r.farms.has(f.farmId)) continue;
    if (f.category && e.category !== f.category) continue;
    if (f.product && e.product !== f.product) continue;
    if (f.feedType && e.feedType !== f.feedType) continue;
    if (f.personId && !r.people.has(f.personId)) continue;
    if (f.from && e.date < f.from) continue;
    if (f.to && e.date > f.to) continue;
    if (f.credit && !(e.partyId && e.kind !== 'party.pay' && (e.paid ?? 0) < e.amount)) continue;
    if (tokens.length && !tokens.every((t) => r.text.includes(t))) continue;
    out.push(e);
    if (e.voided || !r.sign) continue;
    const a = amountIn(e, { cycleId: f.cycleId, farmCycles });
    if (r.sign > 0) inSum += a;
    else outSum += a;
  }
  out.sort((a, b) => cmp(b.date, a.date) || cmp(b.ts || '', a.ts || ''));
  return { entries: out, totals: { count: out.length, in: inSum, out: outSum, net: inSum - outSum } };
}

// ----- تعاملات مورد/تاجر -----
const avg = (amount, qty) => (qty ? mulDiv(amount, QTY, qty) : null);

export function partyActivity(state, partyId, { from = null, to = null } = {}) {
  const buys = new Map();
  const sales = new Map();
  const entries = [];
  const t = { bought: 0, boughtCash: 0, sold: 0, soldCash: 0, paid: 0, collected: 0, count: 0 };
  for (const e of state.entries) {
    if (e.voided || e.partyId !== partyId) continue;
    if ((from && e.date < from) || (to && e.date > to)) continue;
    entries.push(e);
    t.count++;
    if (e.kind === 'party.pay') {
      if (e.dir === 'out') t.paid += e.amount;
      else t.collected += e.amount;
      continue;
    }
    const cash = e.paid ?? e.amount;
    if (e.kind === 'expense') {
      t.bought += e.amount;
      t.boughtCash += cash;
      const key = `${e.category}|${e.feedType || ''}`;
      let b = buys.get(key);
      if (!b) buys.set(key, (b = { key, category: e.category, feedType: e.feedType || null, count: 0, amount: 0, qty: 0, qtyAmount: 0, last: null }));
      b.count++;
      b.amount += e.amount;
      if (e.qty) {
        b.qty += e.qty;
        b.qtyAmount += e.amount;
        if (!b.last || e.date >= b.last.date) b.last = { date: e.date, price: avg(e.amount, e.qty) };
      }
    } else if (e.kind === 'sale') {
      t.sold += e.amount;
      t.soldCash += cash;
      const key = `${e.product}|${e.grade || ''}`;
      let s = sales.get(key);
      if (!s) sales.set(key, (s = { key, product: e.product, grade: e.grade || null, count: 0, amount: 0, qty: 0, priceQty: 0, qtyAmount: 0, weight: 0, weightAmount: 0, last: null }));
      s.count++;
      s.amount += e.amount;
      if (e.qty) {
        s.qty += e.qty;
        // سعر الوحدة (الطبق، الوحدة، أو الطائر لو البيع بالعدد)؛ الطيور بالكيلو سعرها بالوزن.
        if (e.product !== 'birds' || e.per === 'head') {
          s.priceQty += e.qty;
          s.qtyAmount += e.amount;
        }
      }
      if (e.weight) {
        s.weight += e.weight;
        s.weightAmount += e.amount;
      }
      const q = e.product === 'birds' && e.per !== 'head' ? e.weight : e.qty;
      if (q && (!s.last || e.date >= s.last.date)) s.last = { date: e.date, price: avg(e.amount, q) };
    }
  }
  for (const b of buys.values()) b.avg = avg(b.qtyAmount, b.qty);
  for (const s of sales.values()) {
    s.avg = avg(s.qtyAmount, s.priceQty);
    s.avgKg = avg(s.weightAmount, s.weight);
  }
  const byAmount = (a, b) => b.amount - a.amount;
  entries.sort((a, b) => cmp(b.date, a.date) || cmp(b.ts || '', a.ts || ''));
  return { buys: [...buys.values()].sort(byAmount), sales: [...sales.values()].sort(byAmount), totals: t, entries };
}

// ----- العلف بالأنواع في دورة: المشترى (كمية، مبلغ، متوسط السعر) والمستهلك المسجل في اليومية. -----
export function feedTypesOf(C) {
  const out = [];
  for (const [id, v] of Object.entries(C.totals.feedByType || {})) out.push({ feedType: id || null, ...v, avg: avg(v.qtyAmount, v.qty) });
  return out.sort((a, b) => (a.feedType ? 0 : 1) - (b.feedType ? 0 : 1) || b.qty + b.used - (a.qty + a.used));
}
