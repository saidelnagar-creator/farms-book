// إصدار الكود (يتغير مع كل نشر) — مستقل تماماً عن إصدار هيكل البيانات (SCHEMA_VERSION في core/migrations).
export const APP_VERSION = '0.2.0';
export const APP_ID = 'farms-book';
export const APP_NAME = 'دفتر المزارع';
// اسم قاعدة البيانات ثابت للأبد: تغييره = بيانات فارغة. لا تغيّره.
export const DB_NAME = 'farms-book';
// بادئة كل مفاتيح التخزين المحلي والكاش: التطبيق يشارك نطاق github.io مع تطبيقات أخرى (منها «مساعدي» بالبادئة pa).
export const KEY_PREFIX = 'fb';
