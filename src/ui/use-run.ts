"use client";
import { useTransition } from "react";
import type { Result } from "@/server/action";
import { useToast } from "./overlays";

/** Calls a server action, shows a refusal as a toast, and continues only when it worked. */
export function useRun() {
  const toast = useToast();
  const [busy, start] = useTransition();
  const run = <T>(call: () => Promise<Result<T>>, then?: (data: T) => void) =>
    start(async () => {
      const result = await call().catch(() => ({ ok: false as const, error: "مفيش اتصال بالسيرفر. جرّب تاني." }));
      if (!result.ok) return toast(result.error, { bad: true });
      then?.(result.data);
    });
  return { run, busy, toast };
}
