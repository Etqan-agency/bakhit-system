import "server-only";
import { cache } from "react";
import type { Actor } from "@/lib/policy";
import { unreadRooms } from "./domain/chat";
import { needsYou } from "./domain/needs";
import { choicesOf } from "./domain/people";
import { clockOf } from "./domain/time";
import { pushKey } from "./web-push";

/** What follows a person to every page: the bell and their status. The board shows the same list. */
export const deskOf = cache(async (actor: Actor) => {
  const at = Date.now();
  const [needs, unread, choices, clock] = await Promise.all([
    needsYou(actor),
    unreadRooms(actor),
    choicesOf(actor),
    clockOf(actor),
  ]);
  return { at, needs, unread, clock, pushKey, ...choices };
});
export type Desk = Awaited<ReturnType<typeof deskOf>>;
