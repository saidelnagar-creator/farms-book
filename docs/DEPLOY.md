# النشر

التطبيق ملفات ثابتة بمسارات نسبية. الريبو `farms-book` **عام لكنه كود فقط**: لا بيانات فيه أبداً (`input/` و`output/` و`*.xlsx` في `.gitignore`).
البيانات نفسها على موبايل المدير وفي Drive الخاص به فقط.

> **تنبيه:** رابط التطبيق هو «عنوان» بياناته على الموبايل. تغيير اسم الريبو أو المستخدم أو الاستضافة = تطبيق جديد ببيانات فارغة. الانتقال يكون فقط بنسخة احتياطية (تصدير ← التثبيت من الرابط الجديد ← استيراد، أو «استرجاع من Drive»).

## النشر الأول (مرة واحدة)
1. ادمج فرع العمل في `main` (أو اطلب من Claude Code فتح Pull Request ثم ادمجه).
2. في صفحة الريبو: **Settings ← Pages ← Build and deployment ← Source: GitHub Actions**.
3. تبويب **Actions**: سير العمل «نشر التطبيق على GitHub Pages» يعمل تلقائياً (أو Run workflow).
4. بعد دقيقة يعمل الرابط: `https://saidelnagar-creator.github.io/farms-book/`
5. أكمل من `INSTALL_IPHONE.md`.

## النسخ على Google Drive (نفس مشروع Google بتاع «مساعدي»)
1. افتح console.cloud.google.com بنفس الحساب اللي عملت بيه مشروع «مساعدي».
2. **APIs & Services ← Credentials ←** معرّف العميل (OAuth client ID) الموجود ← أضف في:
   - **Authorized JavaScript origins**: `https://saidelnagar-creator.github.io` (غالباً موجود من قبل)
   - **Authorized redirect URIs**: `https://saidelnagar-creator.github.io/farms-book/`
3. **OAuth consent screen ← Test users**: أضف إيميل Gmail بتاع المدير.
4. على موبايل المدير: المزيد ← النسخ الاحتياطي ← «تفعيل النسخ على Drive» ← الصق نفس معرّف العميل ← «حفظ والاتصال بحساب Google» ← يختار حسابه هو.
5. من بعدها: نسخة كاملة بعد كل تعديل، وملف إكسيل جديد أول كل شهر — في Drive بتاع المدير، والتطبيق ما يشوفش أي ملف تاني في حسابه.

## نشر تحديث
1. التعديل في جلسة Claude Code ← الاختبارات تنجح ← دمج في `main`.
2. سير العمل ينشر تلقائياً. على الموبايل يظهر «يوجد تحديث جديد» ← «تحديث الآن». البيانات لا تُمس.

## ملاحظات
- التطبيقات (دفتر الخير، مساعدي، دفتر المزارع) على نفس النطاق `saidelnagar-creator.github.io` لكن كل واحد بقاعدة بيانات وكاش ومفاتيح منفصلة تماماً (`farms-book` / `fb-`).
- بديل للاستضافة: Cloudflare Pages أو Netlify برفع مجلد `app/` (`npm run build:site`). اختر استضافة واحدة قبل التثبيت والتزم بها.
