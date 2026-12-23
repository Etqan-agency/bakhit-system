import { addDays, cairoDay, morningOf } from "./dates";

export const NOTE_KIND = { task: "مهمة", alert: "تنبيه", question: "سؤال" } as const;
export type NoteKind = keyof typeof NOTE_KIND;
export const PRESENCE = { available: "متاح", busy: "مشغول", dnd: "لا تزعج" } as const;
export type Presence = keyof typeof PRESENCE;

export type NeedKind = "notice" | "note" | "reminder" | "announcement";
/** One thing that waits for this person: in the bell, on the board, and in "إشاراتي ومهامي" */
export type Need = {
  /** `<kind>:<id>`, also what a snooze is remembered by */
  key: string;
  kind: NeedKind;
  id: string;
  /** only for notes: a question cannot be closed without an answer */
  note: NoteKind | null;
  title: string;
  /** instead of the title where others may be looking: it quotes an internal note (BR-17) */
  discreet?: string;
  /** who it came from, when it was a person */
  by: string | null;
  customer: { id: string; name: string } | null;
  href: string;
  at: Date;
  /** gets through "do not disturb" */
  important: boolean;
};

/** What rings: with "do not disturb" only the important ones do. The list itself hides nothing. */
export const ringing = (needs: Need[], presence: Presence) =>
  presence === "dnd" ? needs.filter((n) => n.important) : needs;

/** Days ahead for "ذكّرني". Always in the morning of that day. */
export const REMIND = {
  tomorrow: "بكرة",
  three: "بعد 3 أيام",
  sunday: "الأحد",
  week: "بعد أسبوع",
} as const;
export type Remind = keyof typeof REMIND;
export function remindDay(when: Remind, today = cairoDay()): string {
  if (when === "tomorrow") return addDays(today, 1);
  if (when === "three") return addDays(today, 3);
  if (when === "week") return addDays(today, 7);
  // The coming Sunday, the start of the working week. On a Sunday that is the next one.
  return addDays(today, 7 - new Date(today).getUTCDay());
}

/** "لاحقًا". The third choice is a time of their own. */
export const SNOOZE = { hour: "بعد ساعة", tomorrow: "بكرة الصبح" } as const;
export const snoozeUntil = (length: keyof typeof SNOOZE, now = new Date()): Date =>
  length === "tomorrow" ? morningOf(addDays(cairoDay(now), 1)) : new Date(now.getTime() + 3_600_000);
