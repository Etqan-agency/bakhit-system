"use server";
import { z } from "zod";
import { NOTE_KIND, type NoteKind, PRESENCE, type Presence } from "@/lib/needs";
import { change } from "@/server/change";
import { acknowledge, addNote, addReminder, answerNote, finishReminder, snooze } from "@/server/domain/needs";
import { readAllNotices, readNotice } from "@/server/domain/notices";
import { setPresence } from "@/server/domain/people";

const id = z.uuid();
const LATEST_DAYS = 365;

export const seen = change(id, readNotice);
export const seenAll = change(z.null(), readAllNotices);
export const ack = change(id, acknowledge);
export const putOff = change(
  z.object({
    /** of the bell, or of the work on the board */
    key: z.string().regex(/^(now:)?[a-z]+:[0-9a-z_-]{1,40}$/),
    until: z.coerce
      .date<string>("اختار الوقت.")
      .refine((d) => d.getTime() < Date.now() + LATEST_DAYS * 86_400_000, "اختار وقت أقرب."),
  }),
  snooze,
);
export const answer = change(
  z.object({
    id,
    reply: z
      .string()
      .trim()
      .max(1000)
      .transform((v) => v || null),
  }),
  answerNote,
);
export const note = change(
  z.object({
    customerId: id,
    toUserId: z.uuid("اختار المسؤول."),
    kind: z.enum(Object.keys(NOTE_KIND) as [NoteKind, ...NoteKind[]]),
    body: z.string().trim().min(2, "اكتب الملاحظة.").max(1000),
  }),
  addNote,
);
export const remind = change(
  z.object({
    customerId: id,
    day: z.iso.date("اختار اليوم."),
    note: z
      .string()
      .trim()
      .max(200)
      .transform((v) => v || null),
  }),
  addReminder,
);
export const doneReminder = change(id, finishReminder);
export const presence = change(z.enum(Object.keys(PRESENCE) as [Presence, ...Presence[]]), setPresence);
