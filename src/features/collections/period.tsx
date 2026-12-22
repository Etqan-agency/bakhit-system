"use client";
import { useRouter } from "next/navigation";
import type { Period } from "@/server/domain/collections";
import { Keys } from "@/ui/interactive";

export function PeriodKeys({ value, options }: { value: Period; options: (readonly [Period, string])[] }) {
  const router = useRouter();
  return (
    <Keys
      label="الفترة"
      value={value}
      options={options}
      onChange={(next) =>
        router.replace(`/collections/received${next === "month" ? "" : `?period=${next}`}`, { scroll: false })
      }
    />
  );
}
