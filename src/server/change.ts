import "server-only";
import { revalidatePath } from "next/cache";
import type { z } from "zod";
import type { Actor } from "@/lib/policy";
import { action } from "./action";

/** The lists, the boards and the file all show the same customers, so a change makes every one of them stale. */
export const refresh = () => revalidatePath("/", "layout");

/** A server action that changes something: saves, then refreshes whatever screen is open. */
export const change = <S extends z.ZodType>(schema: S, run: (actor: Actor, input: z.output<S>) => Promise<unknown>) =>
  action(schema, async (actor, input) => {
    await run(actor, input);
    refresh();
  });
