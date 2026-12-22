"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { SPANS, type SpanKey } from "@/lib/span";
import { Bars, Keys } from "@/ui/interactive";

export function SpanKeys({ value }: { value: SpanKey }) {
  const router = useRouter();
  return (
    <Keys
      label="الفترة"
      value={value}
      options={Object.entries(SPANS) as [SpanKey, string][]}
      onChange={(next) => router.replace(`/board/company${next === "month" ? "" : `?span=${next}`}`, { scroll: false })}
    />
  );
}

const SHOWN = {
  recurring: ["إيراد متكرر", "اللي الاشتراكات الشغالة بتجيبه في الشهر، بالجنيه"],
  received: ["فلوس دخلت", "الدفعات اللي التحصيل أكّدها كل شهر، بالجنيه"],
  won: ["صفقات جديدة", "قيمة اللي كسبناه كل شهر من غير التجديدات، بالجنيه"],
} as const;
type Shown = keyof typeof SHOWN;
export type MonthPoint = { label: string } & Record<Shown, number>;

/** One measure at a time: they are all pounds, but a month's worth and a year paid at once do not compare. */
export function MonthsChart({ months }: { months: MonthPoint[] }) {
  const [shown, setShown] = useState<Shown>("recurring");
  return (
    <>
      <div className="between">
        <h2>آخر 12 شهر</h2>
        <Keys
          label="الرقم المعروض"
          value={shown}
          options={(Object.keys(SHOWN) as Shown[]).map((key) => [key, SHOWN[key][0]] as const)}
          onChange={setShown}
        />
      </div>
      <small>{SHOWN[shown][1]}</small>
      <Bars key={shown} label={SHOWN[shown][0]} points={months.map((m) => ({ label: m.label, value: m[shown] }))} />
    </>
  );
}
