"use server";
import { z } from "zod";
import { CATALOG, type CatalogName } from "@/lib/catalog";
import { deadlineRules } from "@/lib/deadline-rules";
import { TWO_FACTOR_FOR, type TwoFactorFor } from "@/lib/two-factor";
import { change } from "@/server/change";
import { addEntry, moveEntry, renameEntry, switchEntry } from "@/server/domain/catalog";
import { setDeadlines } from "@/server/domain/deadlines";
import { setTwoFactorFor } from "@/server/domain/security";
import { setFollowUpAfter } from "@/server/domain/settings";

const list = z.enum(Object.keys(CATALOG) as [CatalogName, ...CatalogName[]]);
const name = z.string().trim().min(2, "اكتب الاسم.").max(120, "الاسم طويل زيادة.");
const id = z.uuid();

export const add = change(
  z.object({ list, name, months: z.int().min(1).max(60).nullable(), perBranch: z.boolean() }),
  addEntry,
);
export const rename = change(z.object({ list, id, name }), renameEntry);
export const turn = change(z.object({ list, id, on: z.boolean() }), switchEntry);
export const move = change(z.object({ list, id, by: z.union([z.literal(1), z.literal(-1)]) }), moveEntry);
export const followUp = change(
  z.coerce.number().int().min(1, "يوم واحد على الأقل.").max(30, "30 يوم بالكتير."),
  setFollowUpAfter,
);
export const twoFactorRule = change(
  z.enum(Object.keys(TWO_FACTOR_FOR) as [TwoFactorFor, ...TwoFactorFor[]]),
  setTwoFactorFor,
);
export const deadlines = change(deadlineRules, setDeadlines);
