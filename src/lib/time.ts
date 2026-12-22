import { addDays, cairoDay, earlierDay, startOf, weekOf } from "./dates";

const MINUTE = 60_000;
/** Nobody works longer than this in one go: past it somebody forgot to leave, or typed the wrong hour. */
export const LONGEST_SHIFT = 16 * 60 * MINUTE;

/** "3س 20د". Whole minutes, rounded down, so a total never promises more than there was. */
export function formatSpan(ms: number): string {
  const minutes = Math.max(0, Math.floor(ms / MINUTE));
  const hours = Math.floor(minutes / 60);
  return [hours > 0 && `${hours}س`, (minutes % 60 > 0 || hours === 0) && `${minutes % 60}د`].filter(Boolean).join(" ");
}
/** "3:20:05", for a clock that runs */
export function formatClock(ms: number): string {
  const seconds = Math.max(0, Math.floor(ms / 1000));
  const two = (n: number) => String(n).padStart(2, "0");
  return `${Math.floor(seconds / 3600)}:${two(Math.floor(seconds / 60) % 60)}:${two(seconds % 60)}`;
}

const wall = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Africa/Cairo",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});
/** What an input of type time shows for this moment */
export const cairoTime = (at: Date): string => wall.format(at);
/** The moment a clock in Cairo shows `time` (HH:MM) on that day, also on the nights the clocks change */
export function cairoAt(day: string, time: string): Date {
  const utc = Date.parse(`${day}T${time}:00Z`);
  const found = [2, 3].map((ahead) => new Date(utc - ahead * 60 * MINUTE));
  return found.find((at) => cairoTime(at) === time && cairoDay(at) === day) ?? (found[0] as Date);
}
/** An end before the start is after midnight. */
export function shiftSpan(day: string, from: string, to: string) {
  const startedAt = cairoAt(day, from);
  const endedAt = cairoAt(to > from ? day : addDays(day, 1), to);
  return { startedAt, endedAt };
}

export const weekDays = (sunday: string) => Array.from({ length: 7 }, (_, i) => addDays(sunday, i));
/** The week somebody asked for in the address: its Sunday, and never one that has not begun */
export function askedWeek(value: unknown, today = cairoDay()): string {
  const now = weekOf(today);
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value) || Number.isNaN(Date.parse(value))) return now;
  return earlierDay(weekOf(value), now);
}
export const weekRange = (sunday: string) => ({ from: startOf(sunday), to: startOf(addDays(sunday, 7)) });
