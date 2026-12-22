import "server-only";
import { headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { cache } from "react";
import { visibleNav } from "@/lib/nav";
import type { Actor } from "@/lib/policy";
import { actorOf } from "../domain/people";
import { auth } from ".";

/** Read from the database on every request, so a change of level or status applies immediately. */
export const currentUser = cache(async (): Promise<Actor | null> => {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session) return null;
  const user = await actorOf(session.user.id);
  return user?.status === "disabled" ? null : user;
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
