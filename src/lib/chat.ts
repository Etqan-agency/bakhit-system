type Person = { id: string; name: string };

/** BR-26: how long people may still change or take back what they wrote. After that it is what was said. */
const CHANGEABLE_MS = 24 * 3_600_000;
export const stillChangeable = (at: Date, now = new Date()) => now.getTime() - at.getTime() < CHANGEABLE_MS;

/** Longest name first, so "@محمد علي حسن" is not read as "@محمد علي" */
const byLength = <P extends Person>(people: P[]) => [...people].sort((a, b) => b.name.length - a.name.length);

/** A text cut at its mentions: plain parts are strings, a mention is the person. */
export function splitMentions<P extends Person>(text: string, people: P[]): (string | P)[] {
  const parts: (string | P)[] = [];
  let rest = text;
  while (rest) {
    const at = rest.indexOf("@");
    if (at < 0) break;
    const after = rest.slice(at + 1);
    const person = byLength(people).find((p) => after.startsWith(p.name));
    const end = at + 1 + (person?.name.length ?? 0);
    parts.push(...(person ? [rest.slice(0, at), person] : [rest.slice(0, end)]));
    rest = rest.slice(end);
  }
  if (rest) parts.push(rest);
  return parts.filter((p) => p !== "");
}
export const mentionedIn = (text: string, people: Person[]): string[] => [
  ...new Set(splitMentions(text, people).flatMap((p) => (typeof p === "string" ? [] : [p.id]))),
];

/** What is being typed after an @ right before the cursor, or null */
export function mentionQuery(text: string, cursor: number): string | null {
  const found = /(?:^|\s)@([^\s@]*(?: [^\s@]*)?)$/.exec(text.slice(0, cursor));
  return found ? (found[1] ?? "") : null;
}
