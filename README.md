# CRM عبدالله بخيت

السيستم الداخلي للشركة. الخطة والقرارات في `../ONBOARDING.md`.

## التشغيل

محتاج Node 22+ و pnpm و Docker.

```bash
pnpm install
cp .env.example .env      # أول مرة بس، وحط AUTH_SECRET من: openssl rand -base64 32
pnpm local                # الداتابيز + البريد + التطبيق + الـ worker
pnpm db:seed              # في terminal تاني، أول مرة بس: داتا تجريبية
```

| | |
|---|---|
| التطبيق | http://localhost:3100 |
| البريد (كل رسايل السيستم بتوصل هنا) | http://localhost:8035 |
| Postgres | `127.0.0.1:5440` |

الملفات المرفوعة بتتحفظ في `./storage` (بيتغيّر بـ `STORAGE_DIR`).

`pnpm db:seed --reset` بيمسح الداتا المحلية كلها ويبدأ من جديد. الأمر بيرفض يشتغل على أي داتابيز مش على جهازك.

## الحسابات التجريبية

كلمة المرور للكل: `Bakhit-local-2026`، والبريد بعده `@abdallah-bakhit.com`.

| البريد | مين |
|---|---|
| `gm` | المدير العام: شايف كل حاجة |
| `sales.manager` · `relationship.manager` · `operations.manager` | مديرين الأقسام |
| `viewer` | مشاهد قسم المبيعات: يشوف وما يعدّلش |
| `sales` · `sales2` · `onboarding` · `accounts` · `collections` · `operations` · `technical` | موظفين |

## السيستم بيعمل إيه لوحده

الـ worker بيشغّل المواعيد دي بتوقيت القاهرة، وكمان أول ما يفتح: الاشتراك يبدأ بعد 14 يوم من الدفع، اللي رفض التجديد يتقفل بعد نهاية اشتراكه، تقارير الشهر اللي فات تتفتح، وتنبيهات التجديد تتبعت.

عشان تشوف يوم جاي من غير ما تستناه (على جهازك بس، والتغيير بيتحفظ فعلًا في الداتا المحلية):

```bash
pnpm job                             # القايمة
pnpm job reports.open 2027-01-01     # افتح تقارير ديسمبر
pnpm job renewals.alert 2027-01-05   # التنبيهات اللي هتطلع اليوم ده
```

## طلبات الموقع

سيرفر الموقع بيبعت كل طلب على `POST /api/leads` ومعاه السر `LEADS_TOKEN` (من `.env`). السر ده للسيرفر بس، ممنوع يتحط في كود بيوصل للمتصفح.

```bash
curl -X POST http://localhost:3100/api/leads \
  -H "Authorization: Bearer $LEADS_TOKEN" -H "Content-Type: application/json" \
  -d '{"name":"مطعم التجربة","contactName":"منى","phone":"01012345678","email":"owner@example.com",
       "service":"إدارة الحساب والسمعة","branches":[{"name":"فرع المعادي","city":"القاهرة"}],"message":"محتاج عرض سعر"}'
```

المطلوب `name` و `phone` بس. الرد `201` لعميل جديد، و`200` لو الرقم متسجّل قبل كده (الطلب بيتضاف لملفه، ولو كان خسران بيرجع للمتابعة) أو لو نفس الطلب اتبعت مرتين. للتجربة: `pnpm lead` بيبعت طلب وهمي.

## الفحوصات

```bash
pnpm typecheck && pnpm lint
pnpm test                 # القواعد والداتابيز، على داتابيز منفصلة اسمها crm_test
pnpm e2e                  # رحلات الدخول والانضمام والعملاء والمسار والتشغيل والتجديد والتقارير والتحصيل في المتصفح، على نسخة الـ production (محتاج Google Chrome)
```

`pnpm test` و `pnpm e2e` بيستخدموا نفس داتابيز الاختبار، فشغّلهم واحد ورا التاني.
