// قوائم المزارع الافتراضية وقواعد قابلة للتغيير (جداول لا منطق).
// القوائم تُزرع نسخةً أولى؛ المعرّفات ثابتة للأبد (يُشار إليها من القيود)، والأسماء تتعدل من: المزيد ← القوائم.

export const EXPENSE_CATEGORIES = [
  { id: 'feed', name: 'علف', unit: 'طن', order: 1 },
  { id: 'chicks', name: 'كتاكيت / شراء طيور', unit: 'طائر', order: 2 },
  { id: 'vet', name: 'أدوية وتحصينات وبيطري', order: 3 },
  { id: 'labor', name: 'أجور العمال', order: 4 },
  { id: 'power', name: 'كهرباء', order: 5 },
  { id: 'fuel', name: 'سولار وغاز', order: 6 },
  { id: 'litter', name: 'نشارة / فرشة', order: 7 },
  { id: 'rent', name: 'إيجار', order: 8 },
  { id: 'maint', name: 'صيانة وأعطال', order: 9 },
  { id: 'setup', name: 'تجهيزات ومعدات', order: 10 },
  { id: 'transport', name: 'نقل', order: 11 },
  { id: 'water', name: 'مياه', order: 12 },
  { id: 'trays', name: 'أطباق وكراتين', order: 13 },
  { id: 'misc', name: 'مصروفات أخرى', order: 14 },
  { id: 'opening', name: 'رصيد سابق (قبل التطبيق)', order: 98 },
  { id: 'unclassified', name: 'غير مصنف', order: 99 },
];

export const EGG_GRADES = [
  { id: 'normal', name: 'عادي', order: 1 },
  { id: 'double', name: 'دبل', order: 2 },
  { id: 'broken', name: 'كسر / فرز', order: 3 },
];

// أنواع العلف (لبند «علف»): كل نوع بسعره واستهلاكه. المخزون والجرد للعلف كله.
export const FEED_TYPES = [
  { id: 'starter', name: 'بادي', order: 1 },
  { id: 'grower', name: 'نامي', order: 2 },
  { id: 'finisher', name: 'ناهي', order: 3 },
  { id: 'prelay', name: 'ما قبل البياض', order: 4 },
  { id: 'layer', name: 'بياض', order: 5 },
];

// منتجات البيع ثابتة في الكود لأن لكل منها طريقة حساب.
export const PRODUCTS = {
  eggs: { name: 'بيض', unit: 'طبق', priceLabel: 'سعر الطبق' },
  birds: { name: 'بيع طيور (لحم/قطيع)', unit: 'طائر', priceLabel: 'سعر الكيلو' },
  manure: { name: 'سبلة', unit: 'نقلة', priceLabel: 'السعر' },
  bags: { name: 'شكاير فارغة', unit: 'شيكارة', priceLabel: 'سعر الشيكارة' },
  other: { name: 'إيراد آخر', unit: '', priceLabel: 'السعر' },
  opening: { name: 'مبيعات سابقة (قبل التطبيق)', unit: '', priceLabel: 'السعر' },
};

export const CYCLE_KINDS = { layer: 'بياض', broiler: 'تسمين (لحم)' };
export const CYCLE_STATUS = { active: 'شغالة', sold: 'اتباع القطيع', closed: 'مقفولة' };
export const BREEDS = ['أبيض', 'أحمر', 'بلدي', 'تسمين أبيض', 'ساسو', 'أخرى'];

export const EGGS_PER_TRAY = 30;

// كيلو في كل وحدة كمية (لحساب الاستهلاك بالكيلو وبالجرام لكل طائر). وحدة غير معروفة ⇒ يُعرض الاستهلاك بوحدتها.
export const KG_PER_UNIT = { 'طن': 1000, 'كيلو': 1, 'كجم': 1, 'كيلوجرام': 1, 'شيكارة': 50 };

// أنواع الجرد: الطيور الحية والعلف في المخزن لكل دورة، والنقدية مع المدير (كلها، بلا دورة).
export const COUNT_ITEMS = ['birds', 'feed', 'cash'];

// مراجعة سعر الوحدة عند الشراء: مقارنة بمتوسط آخر «months» شهور (كل الدورات)، وتنبيه لو الفرق > warnPct%.
export const PRICE_CHECK = { months: 3, warnPct: 10 };

// حدود تنبيهات القرار في الشاشة المجمّعة (تتغير هنا بدون برمجة).
export const DECISION_RULES = Object.freeze({
  feedDaysWarn: 5, // العلف المتبقي يكفي أقل من كذا يوم
  feedHorizonDays: 14, // فلوس العلف المطلوبة للأيام الجاية
  layRateDropPts: 5, // نزول نسبة الإنتاج كذا نقطة عن الشهر اللي قبله
  layRateLow: 0.6, // نسبة إنتاج أقل من كذا (بعد انتظام الإنتاج)
  mortalityWarn: 0.02, // نافق الشهر أكبر من كذا من القطيع
  priceWindowDays: 14, // مقارنة سعر البيض في آخر أسبوعين بما قبلها
  priceMovePct: 8, // تغيّر سعر يستحق التنبيه
  dueSoonDays: 7, // الآجل المستحق خلال كذا يوم
  shareMaxDen: 1000000000, // أقصى مقام لكسر حصة (حتى تبقى الحسابات بأعداد صحيحة آمنة)
});

// أنواع قيود الحركات: تظهر في البحث والقوائم.
export const ENTRY_LABELS = {
  expense: 'مصروف',
  sale: 'بيع',
  payment: 'دفعة شريك',
  transfer: 'نقل رصيد بين شريكين',
  shares: 'حصص الشركاء',
  flock: 'إضافة/خصم طيور',
  log: 'إنتاج ونافق',
  count: 'جرد',
  'party.pay': 'سداد/تحصيل آجل',
};
