import "server-only";
import type { z } from "zod";
import type { Actor } from "@/lib/policy";
import { currentUser } from "./auth/session";
import { DomainError } from "./errors";

export type Result<T = void> = { ok: true; data: T } | { ok: false; error: string };

/** Wraps a server action: signed-in and active user, validated input, readable refusals. */
export function action<S extends z.ZodType, T>(schema: S, run: (actor: Actor, input: z.output<S>) => Promise<T>) {
  return async (input: z.input<S>): Promise<Result<T>> => {
    const actor = await currentUser();
    if (actor?.status !== "active") return { ok: false, error: "سجّل دخولك الأول." };
    const parsed = schema.safeParse(input);
    if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "راجع البيانات." };
    try {
      return { ok: true, data: await run(actor, parsed.data) };
    } catch (error) {
      if (error instanceof DomainError) return { ok: false, error: error.message };
      console.error(error);
      return { ok: false, error: "حصلت مشكلة عندنا. جرّب تاني." };
    }
  };
}
