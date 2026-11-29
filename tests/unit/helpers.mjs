// أدوات اختبار مشتركة: دفتر مزروع بمزرعة ودورتين وشركاء ومورد وتاجر (أسماء وأرقام وهمية فقط).
import { Book } from '../../app/src/core/book.js';

export const NOW = '2026-03-01T10:00:00.000Z';
export const opts = { now: NOW };
export const TODAY = '2026-03-01';
export const L = (pounds) => Math.round(pounds * 100); // جنيه → قرش
export const Q = (n) => Math.round(n * 1000); // كمية ×1000

// مزرعة f1 فيها دورتين: c1 بياض 4000 طائر (أنا ½، أ ½) و c2 بياض 1000 طائر (أنا 100%). شريك ب، مورد علف، تاجر بيض.
export function demoBook() {
  const b = Book.seeded();
  b.upsert('person', { id: 'a', name: 'شريك أ' }, opts);
  b.upsert('person', { id: 'b', name: 'شريك ب' }, opts);
  b.upsert('person', { id: 'sup', name: 'مورد علف' }, opts);
  b.upsert('person', { id: 'tr', name: 'تاجر بيض' }, opts);
  b.upsert('farm', { id: 'f1', name: 'مزرعة تجريبية' }, opts);
  b.upsert('cycle', { id: 'c1', farmId: 'f1', name: 'عنبر 1', kind: 'layer', startDate: '2026-01-01', birds: 4000, status: 'active', settleFrom: '2026-02' }, opts);
  b.upsert('cycle', { id: 'c2', farmId: 'f1', name: 'عنبر 2', kind: 'layer', startDate: '2026-01-01', birds: 1000, status: 'active' }, opts);
  b.addEntry({ kind: 'shares', cycleId: 'c1', date: '2026-01-01', from: '2026-01-01', stakes: [{ personId: 'me', num: 1, den: 2 }, { personId: 'a', num: 1, den: 2 }] }, opts);
  b.addEntry({ kind: 'shares', cycleId: 'c2', date: '2026-01-01', from: '2026-01-01', stakes: [{ personId: 'me', num: 1, den: 1 }] }, opts);
  return b;
}

export const exp = (date, category, amount, allocs, extra = {}) => ({ kind: 'expense', date, category, amount, allocs, ...extra });
export const one = (cycleId, amount, extra = {}) => [{ cycleId, amount, ...extra }];
export const eggs = (date, trays, price, allocs, extra = {}) => ({ kind: 'sale', product: 'eggs', grade: 'normal', date, qty: Q(trays), price, amount: Math.round((trays * price)), allocs, ...extra });
export const pay = (personId, dir, date, amount, allocs) => ({ kind: 'payment', personId, dir, date, amount, allocs });
