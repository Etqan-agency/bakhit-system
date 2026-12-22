import { and, eq, exists, or, type SQL, sql } from "drizzle-orm";
import type { Actor } from "@/lib/policy";
import { db } from "../db";
import { customers, roomMembers, rooms } from "../db/schema";
import { customerScope } from "./customers";

/**
 * Which conversations somebody may read. Private rooms and groups: only their members, the general manager
 * included. A customer's room: whoever is or was responsible (BR-15), and whoever may open the customer's file,
 * who does not appear in it as a member.
 */
export async function roomScope(actor: Actor): Promise<SQL | undefined> {
  const member = exists(
    db
      .select({ one: sql`1` })
      .from(roomMembers)
      .where(and(eq(roomMembers.roomId, rooms.id), eq(roomMembers.userId, actor.id))),
  );
  const customer = exists(
    db
      .select({ one: sql`1` })
      .from(customers)
      .where(and(eq(customers.id, rooms.customerId), await customerScope(actor))),
  );
  return or(member, eq(rooms.kind, "announcements"), customer);
}
