"use client";
import { useEffect, useState } from "react";
import { formatClock, formatSpan } from "@/lib/time";

/** Milliseconds since `since`, again every `every`. Nothing until the browser is there: the server's clock is another one. */
function useElapsed(since: Date, every: number) {
  const from = new Date(since).getTime();
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), every);
    return () => clearInterval(timer);
  }, [every]);
  return now === null ? null : Math.max(0, now - from);
}
/** Runs by the second. Hidden from screen readers, which would read out every one of them. */
export function Ticking({ since }: { since: Date }) {
  const ms = useElapsed(since, 1000);
  return (
    <span className="num" dir="ltr" aria-hidden>
      {ms === null ? "–:––:––" : formatClock(ms)}
    </span>
  );
}
/** Whole minutes, with what was there before added */
export function Adding({ since, before }: { since: Date | null; before: number }) {
  return since ? <Running since={since} before={before} /> : formatSpan(before);
}
function Running({ since, before }: { since: Date; before: number }) {
  const ms = useElapsed(since, 15_000);
  return <>{formatSpan(before + (ms ?? 0))}</>;
}
