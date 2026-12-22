import "server-only";
import { eq } from "drizzle-orm";
import { headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { cache } from "react";
import { visibleNav } from "@/lib/nav";
import type { Actor } from "@/lib/policy";
import { db } from "../db";
import { userFunctions, users } from "../db/schema";
import { auth } from ".";

/** Read from the database on every request, so a change of level or status applies immediately. */
export const currentUser = cache(async (): Promise<Actor | null> => {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session) return null;
  const [[user], functions] = await Promise.all([
    db.select().from(users).where(eq(users.id, session.user.id)),
    db.select().from(userFunctions).where(eq(userFunctions.userId, session.user.id)),
  ]);
  if (!user || user.status === "disabled") return null;
  const { id, name, email, status, level, departmentId } = user;
  return { id, name, email, status, level, departmentId, functions: functions.map((f) => f.function) };
});

export async function requireUser(): Promise<Actor> {
  const user = await currentUser();
  if (!user) redirect("/login");
  if (user.status === "pending") redirect("/pending");
  return user;
}

/** For a page of the menu: whoever does not have it there does not have it by address either. */
export async function requirePage(href: string): Promise<Actor> {
  const user = await requireUser();
  if (!visibleNav(user).some((s) => s.pages.some((p) => p.href === href))) notFound();
  return user;
}
