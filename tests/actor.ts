import { eq } from "drizzle-orm";
import type { Actor } from "@/lib/policy";
import { db } from "@/server/db";
import { userFunctions, users } from "@/server/db/schema";

/** A seeded employee by the part of their address before the @ */
export async function actorFor(key: string): Promise<Actor> {
  const user = await db.query.users.findFirst({ where: eq(users.email, `${key}@abdallah-bakhit.com`) });
  if (!user) throw new Error(`The seed has no ${key}`);
  const functions = await db.select().from(userFunctions).where(eq(userFunctions.userId, user.id));
  return { ...user, functions: functions.map((f) => f.function) };
}
