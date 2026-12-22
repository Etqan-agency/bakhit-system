const LETTERS: Record<string, string> = { أ: "ا", إ: "ا", آ: "ا", ٱ: "ا", ى: "ي", ئ: "ي", ؤ: "و", ة: "ه" };

/** ٠-٩ and ۰-۹ to 0-9 */
export function latinDigits(text: string): string {
  return text.replace(/[٠-٩۰-۹]/g, (d) => String(d.charCodeAt(0) & 0xf));
}

/**
 * Folds spelling variants so "أحمد" finds "احمد" and "مدرسة" finds "مدرسه".
 * Must stay in step with the `ar_normalize` SQL function; tests/db.test.ts compares the two.
 */
export function normalizeArabic(text: string): string {
  return latinDigits(text)
    .replace(/[\u064B-\u065F\u0670\u0640]/g, "")
    .replace(/[أإآٱىئؤة]/g, (c) => LETTERS[c] ?? c)
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}
