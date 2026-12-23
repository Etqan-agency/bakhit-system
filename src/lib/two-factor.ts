import { latinDigits } from "./arabic";
import type { Level } from "./labels";

/** Who has to sign in with a second step. Anybody else may. */
export const TWO_FACTOR_FOR = { nobody: "اختياري", managers: "المديرين", everyone: "الكل" } as const;
export type TwoFactorFor = keyof typeof TWO_FACTOR_FOR;
export const isTwoFactorFor = (v: unknown): v is TwoFactorFor => typeof v === "string" && v in TWO_FACTOR_FOR;

export const requiredOf = (rule: TwoFactorFor, level: Level) =>
  rule === "everyone" || (rule === "managers" && (level === "gm" || level === "dept_manager"));

/** A backup code is longer than one of the app, so one field takes both. */
export const APP_DIGITS = 6;
export const BACKUP_DIGITS = 8;
/** What was typed, with any digits and spacing, or null when it cannot be a code */
export function readCode(text: string): { kind: "app" | "backup"; code: string } | null {
  const code = latinDigits(text).replace(/[\s-]/g, "");
  if (!/^\d+$/.test(code)) return null;
  if (code.length === APP_DIGITS) return { kind: "app", code };
  return code.length === BACKUP_DIGITS ? { kind: "backup", code } : null;
}
/** In halves, easier to copy by hand */
export const showCode = (code: string) => `${code.slice(0, BACKUP_DIGITS / 2)} ${code.slice(BACKUP_DIGITS / 2)}`;
