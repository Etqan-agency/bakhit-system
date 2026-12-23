"use server";
import { z } from "zod";
import { action } from "@/server/action";
import { codesLeft, sessionId } from "@/server/auth/session";
import { change } from "@/server/change";
import { endOtherSessions, otherSessions, twoFactorRequired } from "@/server/domain/security";

/** What "الأمان" shows about the person themselves */
export const security = action(z.null(), async (actor) => {
  const [codes, others, required] = await Promise.all([
    codesLeft(actor),
    sessionId().then((id) => otherSessions(actor, id)),
    twoFactorRequired(actor),
  ]);
  return { on: actor.twoFactor === true, codes, others, required };
});
export const signOutElsewhere = change(z.null(), async (actor) => endOtherSessions(actor, await sessionId()));
