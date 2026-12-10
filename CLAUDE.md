# دفتر المزارع — دليل المطوّر (اقرأه قبل أي تعديل)

PWA عربي RTL لمدير مزارع دواجن (بياض وتسمين): مزارع كتير، كل مزرعة فيها دورات (عنابر/قطعان) بشركاء ونسب مختلفة، وحسابات تفصيلية لكل دورة + شاشة مجمّعة للسيولة والقرار.
يعمل أوفلاين على iPhone، بلا backend، والبيانات في IndexedDB على موبايل المدير فقط (+ نسخة على Drive بتاعه). بلا خطوة بناء: ملفات `app/` تُنشر كما هي (ES modules).
مبني على أساس «مساعدي» (`saidelnagar-creator/personal-assistant`) — نفس السجل والتخزين والحماية — لكنه تطبيق منفصل تماماً ببيانات منفصلة.

## الأوامر

```bash
npm install                 # مرة واحدة (اعتماد تطوير واحد: fake-indexeddb)
npm run serve               # خادم محلي http://127.0.0.1:8080
npm run test:unit           # منطق + تخزين + خواص عشوائية + فحص الأصول والخصوصية (Node، ثوانٍ)
npm run test:e2e            # متصفح بمحاكاة iPhone (Playwright/Chromium، ~دقيقة)
npm run sw:assets           # ← بعد أي تعديل داخل app/ (قائمة الأوفلاين وبصمة sw.js)
npm run icons               # إعادة توليد الأيقونات (Playwright)
npm run build:site          # output/site (نشر يدوي بديل لـ GitHub Actions)
```

المهمة لا تُعتبر منتهية قبل نجاح `test:unit` و`test:e2e`.

## المعمارية

```
app/
  src/config/               version.js (APP_VERSION، DB_NAME=farms-book لا يتغير أبداً، KEY_PREFIX=fb)، rules.js
  src/core/                 منطق خالص: لا DOM ولا IndexedDB، يعمل في Node
    engine.js validate.js book.js        الحالة = fold(الأحداث)، التحقق (أقفال متعددة لكل قيد: locksOf)، Book
    backup.js crypto-backup.js drive.js  النسخ والتشفير وعميل Drive (رفع JSON + إنشاء ملف إكسيل)
    xlsx.js                               كاتب XLSX بلا مكتبات
    money.js shares.js util.js sha256.js migrations/ overview.js (التذكيرات)
    modules/common.js        الأشخاص (أنا = المدير، id: me)، المجموعات، التذكيرات اليدوية
    modules/farms/
      config.js              القوائم الافتراضية، المنتجات، DECISION_RULES (حدود التنبيهات)
      index.js               الكيانات والقيود: التحقق، الوصف، الأقفال، التذكيرات
      calc.js                farmData/computeAll: حساب كل الدورات معاً، الأرصدة، النقدية، الآجل (FIFO)، الشهور، المؤشرات، العلف، كشوف الحساب
      shares-math.js         الكسور: التاريخ المعتبر، الحصص في تاريخ، دخول بطيور، خروج، بيع حصة، التقريب الآمن
      flows.js               عمليات تولّد قيوداً عادية: التقسيم بعدد الطيور/الكمية، اقتراح تقسيم الدفعة، دخول/خروج/بيع، بداية من الدفتر
      dashboard.js           الشاشة المجمّعة: moneyTotals، العلف المطلوب، تنبيهات القرار، الأسعار (والعلف بالأنواع)
      reports.js             البحث والفلترة (فهرس لكل نسخة من الحالة + نص محفوظ لكل قيد)، تعاملات المورد/التاجر، العلف بالأنواع
      export.js              شيتات الإكسيل
  src/storage/              store.js (فتح، ترحيل آمن، snapshots، استيراد)، idb.js، mirror.js، drive-sync.js (+ إكسيل شهري)
  src/ui/                   app.js (المسارات، القفل)، components.js، widgets.js (سطر القيد)، privacy.js، forms-common.js
    forms/widgets.js         اختيار دورة/شخص بأزرار، التقسيم على الدورات (allocEditor)، طريقة الدفع، الكمية × السعر
    forms/money.js           مصروف، بيع، سداد/تحصيل
    forms/partners.js        دفعة شريك، الحصص، دخول بطيور، خروج، بيع حصة، بداية من الدفتر
    forms/farm.js            مزرعة، دورة، تربية مشتركة، التسجيل اليومي، الجرد، إضافة/خصم طيور، الإقفال
    screens/                 home (المجمّعة + العلف)، farms (المزارع، الدورة بتبويباتها، الشهر، كشف شريك في دورة)، people (الشركاء، الموردين والتجار: الحساب والآجل والكميات والأسعار)، entry (القيد، كل الحركات بالبحث والفلترة)، prices، backup، more، help، reminders
tests/unit tests/e2e (بيانات وهمية فقط)
docs/                       ASSUMPTIONS (كل قرار)، CHANGELOG، ROADMAP، DEPLOY، INSTALL_IPHONE، SECURITY
input/ output/              بيانات حقيقية — خارج git دائماً
```

**تدفق البيانات:** الواجهة ← `store.run(book => …)` ← `Book.dispatch` (تحقق) ← إلحاق في IndexedDB ← `applyEvent` ← إعادة رسم. الواجهة لا تحسب أرصدة ولا تكتب في IndexedDB مباشرة.

### الأحداث العامة (لا تُضف نوع حدث جديداً — أضف نوع كيان أو قيد في وحدة)
`entity.upsert {kind, item}` · `entry.add {entry}` · `entry.void {entryId, reason, date, replacedBy?}` · `month.close/reopen {scope: 'cycle:<id>', month}` · `settings.set` · `reminder.done`

### الكيانات والقيود (وحدة farms)
| النوع | الحقول |
|---|---|
| `farm` | name, place? |
| `cycle` | farmId, name, kind: layer\|broiler, house?, startDate, birds, ageDays, breed, layStart?, settleFrom?, status, endDate? |
| `category` / `grade` / `feedType` | بنود المصروف (unit للكمية) / أنواع البيض / أنواع العلف (لبند feed) |
| `batch` | تربية مشتركة: name, cycleIds[] |
| `expense` | category, feedType? (للعلف), amount, qty?, price?, **allocs[{cycleId, amount, qty?, personId?}]**, partyId?, paid?, due?, capital?, month? |
| `sale` | product (eggs\|birds\|manure\|bags\|other\|opening), grade?, qty?, weight?, price?, per? (birds: kg افتراضي \| head), culled? (فرزة اتخصمت في اليومية), amount, allocs, partyId?, paid?, due?, capital? |
| `payment` | personId, dir: in (الشريك دفع) \| out (استلم)، amount, allocs[{cycleId, amount}] |
| `transfer` | cycleId, fromId, toId, amount — نقل رصيد بين شريكين (مع بيع حصة) |
| `shares` | cycleId, **from (تاريخ)**, stakes[{personId, num, den}] مجموعها 1 بالضبط |
| `flock` | cycleId, count (±) — إضافة/خصم طيور |
| `log` | cycleId, days?, trays?, grades? {gradeId: أطباق} مجموعها = trays, deaths?, culls? (فرز ينقص العدد), feed?, feedType?, weight? (جم) |
| `count` | item: birds\|feed (cycleId, qty) أو cash (amount) |
| `party.pay` | partyId, dir: out (سداد لمورد) \| in (تحصيل من تاجر), amount |

## قواعد المحاسبة

1. **سجل append-only.** لا حدث يُعدَّل ولا يُحذف؛ التعديل = إلغاء + قيد جديد بـ `replaces`. لا رصيد مخزَّن.
2. **أعداد صحيحة فقط.** المبالغ بالقرش (×100)، الكميات ×1000. التحويل في `money.js` فقط. التقسيم بـ `splitByWeights`/`splitAmount`: آخر بند يأخذ الباقي.
3. **allocs**: مجموعها = المبلغ دائماً؛ لو أكتر من سطر والقيد فيه qty (أو weight) فكل سطر له كميته ومجموعها = كمية القيد. `personId` في السطر = المبلغ كله على شريك بعينه.
4. **الحصص من تاريخ**: القيد يتوزع بالحصص السارية في `effectiveDate(e)` (التاريخ محصوراً داخل شهر الحساب). تعدد نسخ في نفس اليوم ⇒ الأحدث تسجيلاً.
5. **partyId + paid = amount** = كاش باسم المورد/التاجر (بلا فاتورة آجل)؛ paid < amount = آجل.
6. **رصيد الشريك في الدورة** = paidIn − paidOut + transIn − transOut + results. **نقدية الدورة** = دفعات الشركاء − استلامهم + المحصَّل من المبيعات − المدفوع من المصروفات + التحصيل/السداد المنسوب. **الآجل** يُسدد/يُحصَّل لأقدم فاتورة أولاً وينسب لدوراتها؛ الزيادة = مقدم في `general.cash`.
7. **المراحل** للبياض بشهر الحساب (تأسيس ← بشاير ← منتظم) مثل «مساعدي»؛ التسمين كله تأسيس. `capital` أو `opening` = رأسمالي في أي مرحلة.
8. **الإقفال** لكل دورة بالشهر: قيد مقسوم مقفول لو أي دورة فيه شهرها مقفول. الدفعات/النقل/السداد حرة.

## ما لا يجوز كسره

- **الثوابت** (`tests/unit/property.test.mjs`، 40 دفتر عشوائي): لكل دورة نقدية + ليها − عليها = مجموع أرصدة الشركاء (+ غير الموزَّع)؛ نتيجة الدورة = مجموع أنصبة الشهور = مجموع نتائج الشركاء؛ نقدية كل الدورات + العام = النقدية المحسوبة مباشرة (`cashAt`)؛ لا فاتورة بمتبقي سالب؛ العلف بالأنواع مجموعه = بند العلف؛ إجمالي البحث بدورة = مبيعاتها ومصروفاتها و`signOf` = اتجاه الوصف؛ إعادة البناء من السجل تعطي نفس النتائج.
- **الأحداث لا تتغير بعد إضافتها**: نص النسخة الاحتياطية محفوظ لكل حدث (`eventJSON` في `backup.js`) ونص البحث لكل قيد بمعرّفه. أي كود يعدّل حدثاً أو قيداً في مكانه يكسر الاتنين.
- **فصل الكود عن البيانات:** `DB_NAME = farms-book` وأسماء المخازن ثابتة. `sw.js` لا يلمس IndexedDB. كاش الأصول يبدأ بـ `fb-assets-` ولا يبدأ به أي كاش آخر (المرآة `fb-mirror-v1`). كل مفاتيح localStorage تبدأ بـ `fb` (نفس نطاق github.io مع «مساعدي» و«دفتر الخير»).
- **لا تحذف نوع كيان/قيد له بيانات منشورة** ولا تغيّر معنى حقل مخزَّن؛ تغيير المعنى = ترحيل جديد في `core/migrations/`.
- **لا بيانات حقيقية في git:** لا أسماء ولا أرقام حقيقية في الكود أو الاختبارات أو التوثيق. `input/` و`output/` في `.gitignore`. لو عندك أسماء حقيقية محلياً ضعها في `input/real-names.txt` (سطر لكل اسم) فيفحصها `sw-assets.test.mjs`.
- **كل المسارات نسبية** (`./`). لا CDN ولا مكتبات خارجية.
- **الأمان:** لا `innerHTML` ولا `eval`/`new Function` ولا كود/نمط مضمَّن (CSP في `index.html`). الاتصال الخارجي الوحيد: `www.googleapis.com` (Drive، عناوينه في `core/drive.js` فقط).
- **الخصوصية:** كل رقم معروض يمر من `row`/`stat`/`kv`/`table` ليخضع لإخفاء الأرصدة.
- **رسائل وواجهة بالعربية** (مصري بسيط)، موبايل أولاً، حقول الإدخال ≥ 16px.
- **iPhone داخل النوافذ:** الاختيار بـ `pickButton`/`pickOption`/`chips` (وفي النماذج `cyclePick`/`personPick`) لا `<select>` داخل سطور متكررة. `openSheet` يثبّت الصفحة الخلفية.

## إضافة ميزة
1. قاعدة قابلة للتغيير ⇒ `config.js` (`DECISION_RULES` …) أو إعداد.
2. منطق جديد في `core/modules/farms/` كدالة خالصة + اختبار وحدة؛ نوع قيد جديد ⇒ `index.js` (validate/describe/locksOf) + معالجته في `computeAll` + `signOf` في `reports.js` + توليده في `property.test.mjs` + عمود في `export.js`.
   قائمة افتراضية جديدة ⇒ `config.js` + `seeds` في `index.js`؛ بتوصل للأجهزة القديمة لوحدها عند الفتح (`_addMissingSeeds`).
   القوائم الطويلة ⇒ `entryList`/`pagedList` (50 سطر + «عرض المزيد»)، ولا تبني نصوص بحث أو `describeEntry` لكل القيود في الرسم.
3. الواجهة: نموذج في `ui/forms/` يحفظ عبر `store.run`، وشاشة/مسار في `ui/app.js`.
4. `npm run sw:assets` ثم `npm run test:unit && npm run test:e2e`، حدّث `docs/CHANGELOG.md` وارفع `APP_VERSION`، والقرارات في `docs/ASSUMPTIONS.md`.

## النشر
- GitHub Actions (`.github/workflows/pages.yml`) ينشر `app/` على GitHub Pages عند كل دفع لـ `main`: `https://saidelnagar-creator.github.io/farms-book/`. الريبو عام لكنه **كود فقط**.
- **تغيير رابط التطبيق = مخزن بيانات جديد فارغ على الموبايل.** لا تغيّر اسم الريبو ولا المستخدم بعد التثبيت إلا بنسخة احتياطية.
- Drive: نفس OAuth Client ID بتاع «مساعدي» + redirect URI `…/farms-book/` + إيميل المدير في Test users (التفاصيل `docs/DEPLOY.md`).

## بيئة الاختبار
- E2E: Playwright المثبت عالمياً + Chromium بمحاكاة iPhone 14 على مسار فرعي `/farms-book/`. WebKit غير مثبت.
- التخزين في Node عبر `fake-indexeddb`.
- الاختبارات تستخدم تاريخ الجهاز الفعلي في الواجهة؛ اختبارات الوحدة بتواريخ ثابتة.
