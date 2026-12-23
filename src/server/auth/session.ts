import "server-only";
import { headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { cache } from "react";
import { visibleNav } from "@/lib/nav";
import type { Actor } from "@/lib/policy";
import { actorOf } from "../domain/people";
import { mustSetUp } from "../domain/security";
import { auth } from ".";

const session = cache(async () => auth.api.getSession({ headers: await headers() }));
export const sessionId = async () => (await session())?.session.id ?? "";
/** How many backup codes somebody has not used yet */
export const codesLeft = async (actor: Actor) =>
  actor.twoFactor ? (await auth.api.viewBackupCodes({ body: { userId: actor.id } })).backupCodes.length : 0;

/** Read from the database on every request, so a change of level or status applies immediately. */
export const currentUser = cache(async (): Promise<Actor | null> => {
  const signedIn = await session();
  if (!signedIn) return null;
  const user = await actorOf(signedIn.user.id);
  return user?.status === "disabled" ? null : user;
});

/** For everything that is not a page: the same people `requireUser` lets in, null for anybody else */
export const activeUser = async (): Promise<Actor | null> => {
  const user = await currentUser();
  return user?.status === "active" && !(await mustSetUp(user)) ? user : null;
};

export async function requireUser(): Promise<Actor> {
  const user = await currentUser();
  if (!user) redirect("/login");
  if (user.status === "pending") redirect("/pending");
  if (await mustSetUp(user)) redirect("/secure");
  return user;
}

/** For a page of the menu: whoever does not have it there does not have it by address either. */
export async function requirePage(href: string): Promise<Actor> {
  const user = await requireUser();
  if (!visibleNav(user).some((s) => s.pages.some((p) => p.href === href))) notFound();
  return user;
}
