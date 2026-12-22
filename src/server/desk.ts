import "server-only";
import { cache } from "react";
import type { Actor } from "@/lib/policy";
import { unreadRooms } from "./domain/chat";
import { needsYou } from "./domain/needs";
import { presenceOf } from "./domain/people";

/** What follows a person to every page: the bell and their status. The board shows the same list. */
export const deskOf = cache(async (actor: Actor) => {
  const at = Date.now();
  const [needs, unread, presence] = await Promise.all([needsYou(actor), unreadRooms(actor), presenceOf(actor)]);
  return { at, needs, unread, presence };
});
export type Desk = Awaited<ReturnType<typeof deskOf>>;
