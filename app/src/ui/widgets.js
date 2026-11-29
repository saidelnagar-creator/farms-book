// عناصر عرض مشتركة بين الشاشات.
import { h } from './dom.js';
import { ctx, F } from './ctx.js';
import { row, badge, list, empty } from './components.js';
import { describeEntry } from '../core/engine.js';

const uiState = new Map();
// حالة واجهة تبقى بين إعادة الرسم (فلاتر، فترة مختارة).
export function ui(key, defaults) {
  if (!uiState.has(key)) uiState.set(key, { ...defaults });
  return uiState.get(key);
}

export const collator = new Intl.Collator('ar', { numeric: true });

// سطر قيد. cycleId: يعرض نصيب هذه الدورة من القيد المقسوم.
export function entryRow(e, { cycleId = null, showCycles = true } = {}) {
  const d = describeEntry(ctx.state, e);
  let amount = d.amount;
  if (cycleId && e.allocs) amount = e.allocs.filter((a) => a.cycleId === cycleId).reduce((s, a) => s + a.amount, 0);
  const shown = amount ? (d.sign > 0 ? F.money(amount, { sign: true }) : d.sign < 0 ? F.money(-amount) : F.money(amount)) : '';
  const credit = e.partyId && e.paid !== undefined && e.paid < e.amount ? (e.paid ? 'جزء آجل' : 'آجل') : '';
  const split = cycleId && e.allocs?.length > 1 ? `من ${F.money(d.amount)}` : '';
  const sub = [F.date(e.date), e.month && e.month !== e.date.slice(0, 7) ? `على حساب ${F.month(e.month)}` : '', showCycles && !cycleId ? d.cycles : '', split, credit, e.note].filter(Boolean).join(' · ');
  return row({
    title: d.title,
    subtitle: sub,
    value: shown,
    valueClass: e.voided ? '' : d.sign > 0 ? 'pos' : d.sign < 0 ? 'neg' : '',
    cls: e.voided ? 'voided' : '',
    badge: e.voided ? badge('ملغى', 'bad') : e.replaces ? badge('معدَّل', 'info') : null,
    onclick: () => ctx.nav(`#/entry/${e.id}`),
    pg: 'entries',
    pk: 'entries|rows',
    maskSub: false,
  });
}

export function entryList(entries, { emptyText = 'لا توجد حركات', limit = 300, cycleId = null } = {}) {
  if (!entries.length) return empty(emptyText);
  const el = list(entries.slice(0, limit).map((e) => entryRow(e, { cycleId })));
  if (entries.length > limit) el.append(h('div', { class: 'empty small', text: `يُعرض ${F.num(limit)} من ${F.num(entries.length)}` }));
  return el;
}

export const signClass = (u) => (u > 0 ? 'pos' : u < 0 ? 'neg' : '');
