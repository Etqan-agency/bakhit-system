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

## الفحوصات

```bash
pnpm typecheck && pnpm lint
pnpm test                 # القواعد والداتابيز، على داتابيز منفصلة اسمها crm_test
pnpm e2e                  # رحلات الدخول والانضمام والعملاء في المتصفح، على نسخة الـ production (محتاج Google Chrome)
```

`pnpm test` و `pnpm e2e` بيستخدموا نفس داتابيز الاختبار، فشغّلهم واحد ورا التاني.
