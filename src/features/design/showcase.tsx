"use client";
import { ArrowLeftRight, Bell, Check, Clock, Plus, ShoppingBag, Trash2, TriangleAlert, Wallet } from "lucide-react";
import { type ReactNode, useState } from "react";
import { NeedList } from "@/features/needs/needs";
import { type Need, PRESENCE, type Presence } from "@/lib/needs";
import { Board } from "@/ui/board";
import { Logo } from "@/ui/brand";
import { Bars, Block, Dial, Keys, Page, PageHead, Switch, Tabs, Ticks } from "@/ui/interactive";
import { Menu } from "@/ui/menu";
import { Metric } from "@/ui/metric";
import { Dialog, Drawer, useToast } from "@/ui/overlays";
import { Face } from "@/ui/presence";
import {
  Avatar,
  Button,
  Chip,
  Delta,
  EmptyState,
  Fact,
  Field,
  IconButton,
  Input,
  Pit,
  Progress,
  Rank,
  SearchInput,
  Select,
  Setting,
  Skeleton,
  StageProgress,
  Textarea,
} from "@/ui/primitives";
import styles from "./showcase.module.css";

const NEEDS: Need[] = [
  {
    key: "note:sample",
    kind: "note",
    id: "sample",
    note: "question",
    title: "العميل راضي عن الشغل؟ التجديد قرّب.",
    by: "رانيا البدري",
    customer: { id: "sample", name: "عيادات النور للأسنان" },
    href: "/design",
    at: new Date("2026-12-22T09:00:00Z"),
    important: false,
  },
  {
    key: "announcement:sample",
    kind: "announcement",
    id: "sample",
    note: null,
    title: "إجازة رأس السنة يوم الخميس.",
    by: null,
    customer: null,
    href: "/design",
    at: new Date("2026-12-22T08:00:00Z"),
    important: true,
  },
];
const TOKENS = [
  "--blue",
  "--royal",
  "--navy",
  "--ink-blue",
  "--sky",
  "--mint",
  "--lemon",
  "--rose",
  "--mist",
  "--base",
  "--card",
  "--solid",
  "--fill",
  "--fill-2",
  "--muted",
  "--data",
];
const VIEWS = [
  ["all", "الكل", 50],
  ["sales", "المبيعات", 16],
  ["onboarding", "التجهيز", 9],
  ["operations", "التشغيل", 8],
] as const;
const PERIODS = [
  ["week", "أسبوع"],
  ["month", "شهر"],
] as const;
const WEEK = [
  ["السبت", 6, 4],
  ["الأحد", 14, 11],
  ["الاثنين", 11, 13],
  ["الثلاثاء", 18, 12],
  ["الأربعاء", 15, 14],
  ["الخميس", 21, 16],
  ["الجمعة", 3, 5],
] as const;
const MONTH = Array.from({ length: 30 }, (_, i) => ({
  label: String(i + 1),
  value: 8 + ((i * 7) % 13) + Math.round(i / 3),
}));
const LANES = [
  { key: "new", title: "عميل جديد", empty: "مفيش حد مستني" },
  { key: "talks", title: "متابعة", empty: "مفيش صفقات شغّالة" },
  { key: "won", title: "صفقة رابحة", note: "بتقبل من المتابعة بس", empty: "لسه مفيش صفقات رابحة" },
];
const CARDS = [
  { id: "1", name: "عيادات النور للأسنان", service: "إدارة الحساب والسمعة", lane: "new" },
  { id: "2", name: "جيم باور هاوس", service: "تأسيس ملف جديد", lane: "new" },
  { id: "3", name: "كافيه ركن القهوة", service: "فك تعليق وحظر", lane: "talks" },
];

const Card = ({ title, children }: { title: string; children: ReactNode }) => (
  <Block className="card pad stack">
    <h2>{title}</h2>
    {children}
  </Block>
);

export function Showcase() {
  const notify = useToast();
  const [view, setView] = useState<(typeof VIEWS)[number][0]>("all");
  const [period, setPeriod] = useState<(typeof PERIODS)[number][0]>("week");
  const [on, setOn] = useState(true);
  const [metric, setMetric] = useState(0);
  const [dialog, setDialog] = useState(false);
  const [drawer, setDrawer] = useState(false);
  const [cards, setCards] = useState(CARDS);
  const [ticks, setTicks] = useState([
    { id: "a", label: "صلاحية الدخول على الحساب", done: true },
    { id: "b", label: "اللوجو بجودة عالية", done: false },
    { id: "c", label: "صور الفرع من بره وجوه", done: false },
  ]);
  const ready = Math.round((ticks.filter((t) => t.done).length / ticks.length) * 100);

  return (
    <Page>
      <PageHead title="نظام التصميم" note="كل قطعة بنبني بيها الشاشات، بنفس شكلها وحركتها الحقيقية">
        <Button icon={Plus} primary onClick={() => setDialog(true)}>
          افتح نافذة
        </Button>
        <Button icon={ArrowLeftRight} onClick={() => setDrawer(true)}>
          افتح درج
        </Button>
      </PageHead>

      <div className="g3 metrics">
        {(
          [
            ["قيد التفاوض", ShoppingBag, 1284, 12.4],
            ["مستحق التحصيل", Wallet, 342600, -3.1],
            ["محتاج تدخّل", TriangleAlert, 7, 2],
          ] as const
        ).map(([label, icon, value, delta], i) => (
          <Block key={label}>
            <Metric
              icon={icon}
              label={label}
              value={value}
              note="مقارنة بالشهر اللي فات"
              pressed={metric === i}
              onPress={() => setMetric(i)}
              aside={<Delta value={delta} />}
            />
          </Block>
        ))}
      </div>

      <div className="split">
        <Card title="أعمدة البيانات">
          <Keys label="الفترة" value={period} onChange={setPeriod} options={PERIODS} />
          <Bars
            key={period}
            label="عملاء جدد"
            points={period === "week" ? WEEK.map(([label, value, before]) => ({ label, value, before })) : MONTH}
          />
        </Card>
        <Card title="حلقة الإنجاز وقائمة المراجعة">
          <Dial value={ready} note="من المتطلبات وصل" />
          <Ticks
            items={ticks}
            onToggle={(id) => setTicks((all) => all.map((t) => (t.id === id ? { ...t, done: !t.done } : t)))}
          />
        </Card>
      </div>

      <Card title="خطوات المسار">
        <StageProgress steps={["المبيعات", "التجهيز", "التشغيل", "الاشتراك"]} at={2} />
      </Card>

      <Block>
        <Tabs label="المراحل" value={view} onChange={setView} options={VIEWS} />
      </Block>

      <Board
        lanes={LANES}
        items={cards}
        laneOf={(c) => c.lane}
        targets={(c) => (c.lane === "new" ? ["talks"] : ["new", "talks", "won"].filter((l) => l !== c.lane))}
        onMove={(card, lane) => setCards((all) => all.map((c) => (c.id === card.id ? { ...c, lane } : c)))}
        render={(card) => (
          <>
            <strong>{card.name}</strong>
            <small>{card.service}</small>
            <div className="between">
              <Avatar name="كريم فؤاد" />
              <Menu
                label={`خطوات ${card.name}`}
                items={[{ label: "تم", icon: Check, onSelect: () => notify("اتسجّل إنه تم") }]}
              />
            </div>
          </>
        )}
      />

      <div className="g3">
        <Card title="أزرار">
          <div className={styles.wrap}>
            <Button primary>أساسي</Button>
            <Button>عادي</Button>
            <Menu
              label="خيارات"
              text="بقايمة"
              icon={Clock}
              items={[{ label: "بعد ساعة", icon: Clock, onSelect: () => notify("هترجعلك في وقتها") }]}
            />
            <Button icon={Plus}>بأيقونة</Button>
            <Button disabled>مقفول</Button>
            <IconButton icon={Trash2} label="حذف" />
          </div>
          <div className={styles.wrap}>
            <Button icon={Bell} onClick={() => notify("اتحفظ")}>
              إشعار نجاح
            </Button>
            <Button icon={Bell} onClick={() => notify("ما اتحفظش. جرّب تاني.", { bad: true })}>
              إشعار خطأ
            </Button>
          </div>
        </Card>
        <Card title="حالات">
          <div className={styles.wrap}>
            <Chip>محايد</Chip>
            <Chip tone="good">نشط</Chip>
            <Chip tone="info">معلومة</Chip>
            <Chip tone="warn">قرّب</Chip>
            <Chip tone="bad">متأخر</Chip>
          </div>
          <div className={styles.wrap}>
            <Delta value={8.2} />
            <Delta value={-4.5} />
            <Rank top>1</Rank>
            <Rank>2</Rank>
            <Pit icon={Bell} />
            <Avatar name="ندى الجمال" />
          </div>
          <Progress label="نسبة" value={64} />
        </Card>
        <Card title="حقائق وإعدادات">
          <Fact label="قيمة الصفقة">38,400 ج.م</Fact>
          <Setting title="ملخص الصباح" note="يظهر أول ما تفتح لوحتك">
            <Switch checked={on} onChange={setOn} label="ملخص الصباح" />
          </Setting>
        </Card>
      </div>

      <div className="g3">
        <Card title="حقول">
          <Field label="اسم العميل">
            <Input defaultValue="عيادات النور" />
          </Field>
          <Field label="الموبايل" error="الرقم ناقص">
            <Input dir="ltr" defaultValue="0100 123" aria-invalid />
          </Field>
          <Field label="المصدر">
            <Select
              label="المصدر"
              options={[
                ["website", "الموقع"],
                ["referral", "ترشيح"],
              ]}
            />
          </Field>
          <Textarea aria-label="ملاحظة" placeholder="حصل إيه مع العميل؟" rows={2} />
          <SearchInput placeholder="دوّر على عميل" />
        </Card>
        <Card title="بيحمّل">
          <Skeleton height={22} width="55%" />
          <Skeleton />
          <Skeleton width="82%" />
          <Skeleton height={88} />
        </Card>
        <Card title="يحتاجك، وحالة الزميل">
          <NeedList needs={NEEDS} />
          {(Object.entries(PRESENCE) as [Presence, string][]).map(([key, label]) => (
            <span key={key} className="row">
              <Face name="يارا الطحان" presence={key} />
              {label}
            </span>
          ))}
        </Card>
        <Block className="card">
          <EmptyState title="مفيش حاجة هنا">أول ما تضيف عميل هيظهر في المكان ده.</EmptyState>
        </Block>
      </div>

      <div className="split">
        <Card title="الألوان">
          <div className={styles.colours}>
            {TOKENS.map((token) => (
              <div key={token}>
                <i style={{ background: `var(${token})` }} />
                <small dir="ltr">{token.slice(2)}</small>
              </div>
            ))}
          </div>
        </Card>
        <Card title="الخطوط والشعار">
          <p className="type-ar">كل عميل عارفين هو فين ومين مسؤول عنه</p>
          <p className="type-num" dir="ltr">
            0123456789
          </p>
          <div className="logo-box solid">
            <Logo width={190} white />
          </div>
          <div className="logo-box grad">
            <Logo width={190} white />
          </div>
        </Card>
      </div>

      <Dialog
        open={dialog}
        onOpenChange={setDialog}
        icon={Plus}
        title="عميل جديد"
        note="مثال على نافذة فيها نموذج"
        width={460}
        footer={
          <>
            <Button onClick={() => setDialog(false)}>إلغاء</Button>
            <Button
              primary
              onClick={() => {
                setDialog(false);
                notify("ده مثال، مفيش حاجة اتحفظت");
              }}
            >
              حفظ
            </Button>
          </>
        }
      >
        <div className="body stack">
          <Field label="اسم العميل">
            <Input />
          </Field>
          <Field label="الموبايل">
            <Input dir="ltr" inputMode="tel" />
          </Field>
        </div>
      </Dialog>
      <Drawer
        open={drawer}
        onOpenChange={setDrawer}
        title="تفاصيل سريعة"
        note="بتفتح من غير ما تسيب الصفحة"
        footer={<Button onClick={() => setDrawer(false)}>تمام</Button>}
      >
        <div className="stack">
          <Fact label="المرحلة">التجهيز</Fact>
          <Fact label="المسؤول">محمود شاهين</Fact>
        </div>
      </Drawer>
    </Page>
  );
}
