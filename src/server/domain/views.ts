import { and, asc, count, eq } from "drizzle-orm";
import type { Actor } from "@/lib/policy";
import { db } from "../db";
import { savedViews } from "../db/schema";
import { DomainError } from "../errors";

const MOST = 12;
const mine = (actor: Actor) => and(eq(savedViews.userId, actor.id), eq(savedViews.page, "customers"));

export const listViews = (actor: Actor) =>
  db
    .select({ id: savedViews.id, name: savedViews.name, query: savedViews.query })
    .from(savedViews)
    .where(mine(actor))
    .orderBy(asc(savedViews.createdAt));

export async function saveView(actor: Actor, input: { name: string; query: string }) {
  const [saved] = await db.select({ total: count() }).from(savedViews).where(mine(actor));
  if ((saved?.total ?? 0) >= MOST) throw new DomainError(`عندك ${MOST} عرض محفوظ. امسح واحد الأول.`);
  await db.insert(savedViews).values({ userId: actor.id, page: "customers", ...input });
}

export const removeView = (actor: Actor, id: string) =>
  db.delete(savedViews).where(and(mine(actor), eq(savedViews.id, id)));
