// سجل الوحدات. لا تحذف وحدة لها بيانات: الأحداث المخزّنة تحتاج تعريف أنواعها لتُقرأ.
import common from './common.js';
import farms from './farms/index.js';

export const MODULES = [common, farms];
export const moduleById = (id) => MODULES.find((m) => m.id === id) || null;
