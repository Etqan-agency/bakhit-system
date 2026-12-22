"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { ISSUE, type IssueType } from "@/lib/labels";
import { action } from "@/server/action";
import { change, refresh } from "@/server/change";
import { customerFile } from "@/server/domain/customer-file";
import {
  claimIssue,
  issuesOf,
  listSpecialists,
  raiseIssue,
  reopenIssue,
  solveIssue,
  startIssue,
} from "@/server/domain/issues";
import { readNotice } from "@/server/domain/notices";
import {
  addTask,
  finishService,
  finishTask,
  listTemplates,
  moveTask,
  removeTask,
  resumeService,
  tasksOf,
} from "@/server/domain/operations";

const customerId = z.uuid();
const item = z.object({ customerId, id: z.uuid() });
const chosen = z.union([z.literal("").transform(() => null), z.uuid()]);
const day = z.union([z.literal("").transform(() => null), z.iso.date("الموعد مش مظبوط.")]);

/** The work drawer: one customer, what is open on it and what may be added. */
export const openWork = action(customerId, async (actor, id) => {
  const file = await customerFile(actor, id);
  if (!file) return null;
  const [tasks, issues, templates, specialists] = await Promise.all([
    tasksOf(id),
    issuesOf(id),
    listTemplates(),
    listSpecialists(),
  ]);
  return { file, tasks, issues, templates, specialists };
});

export const add = change(
  z
    .object({ customerId, templateId: chosen, title: z.string().trim().max(200), branchId: chosen, dueOn: day })
    .refine((t) => t.templateId || t.title.length >= 2, "اكتب المهمة."),
  addTask,
);
export const finish = change(item.extend({ done: z.boolean() }), finishTask);
export const move = change(item.extend({ dueOn: day }), moveTask);
export const remove = change(item, removeTask);
export const closeService = change(customerId, finishService);
export const reopenService = change(customerId, resumeService);

export const raise = change(
  z.object({
    customerId,
    type: z.enum(Object.keys(ISSUE) as [IssueType, ...IssueType[]]),
    title: z.string().trim().min(3, "اكتب المشكلة في سطر.").max(200),
    specialistId: chosen,
  }),
  raiseIssue,
);
export const take = change(item, claimIssue);
export const start = change(item, startIssue);
export const reopen = change(item, reopenIssue);
/** Answers with how many issues are still open */
export const solve = action(item, async (actor, input) => {
  const left = await solveIssue(actor, input);
  refresh();
  return left;
});

export const seen = action(z.uuid(), async (actor, id) => {
  await readNotice(actor, id);
  revalidatePath("/board");
});
