import "server-only";
import type { z } from "zod";
import type { Actor } from "@/lib/policy";
import { inArabic, problemOf } from "@/lib/problem";
import { activeUser } from "./auth/session";
import { DomainError } from "./errors";

export type Result<T = void> = { ok: true; data: T } | { ok: false; error: string };

/** Postgres refuses this one character in a text. Nobody types it, but a paste may carry it. */
const clean = (input: unknown): unknown => {
  if (typeof input === "string") return input.replaceAll("\0", "");
  if (Array.isArray(input)) return input.map(clean);
  if (input && Object.getPrototypeOf(input) === Object.prototype)
    return Object.fromEntries(Object.entries(input).map(([key, value]) => [key, clean(value)]));
  return input;
};

/** Wraps a server action: signed-in and active user, validated input, readable refusals. */
export function action<S extends z.ZodType, T>(schema: S, run: (actor: Actor, input: z.output<S>) => Promise<T>) {
  return async (input: z.input<S>): Promise<Result<T>> => {
    const actor = await activeUser();
    if (!actor) return { ok: false, error: "سجّل دخولك الأول." };
    const parsed = schema.safeParse(clean(input), { error: inArabic });
    if (!parsed.success) return { ok: false, error: problemOf(parsed.error.issues) };
    try {
      return { ok: true, data: await run(actor, parsed.data) };
    } catch (error) {
      if (error instanceof DomainError) return { ok: false, error: error.message };
      console.error(error);
      return { ok: false, error: "حصلت مشكلة عندنا. جرّب تاني." };
    }
  };
}
