import { type Need, NOTE_KIND } from "./needs";
import { things } from "./plural";

/** What a device shows. `public/sw.js` reads the same names. */
export type Letter = {
  title: string;
  body: string;
  /** where a tap leads */
  href: string;
  /** a second one about the same thing takes the place of the first */
  tag: string;
  /** shown even to somebody who is looking at the system right now */
  always?: true;
};
/** Phones show a few lines, and the services refuse long messages. */
const LONGEST = 180;
const short = (text: string) => (text.length > LONGEST ? `${text.slice(0, LONGEST - 1)}…` : text);
const COMPANY = "عبدالله بخيت";

/** BR-17: a locked phone on the table is seen by customers too, so of a note it says only that there is one. */
export function letterOf(need: Need): Letter {
  const rest = { href: need.href, tag: need.key };
  const customer = need.customer?.name;
  if (need.kind === "note") {
    return {
      title: `${NOTE_KIND[need.note ?? "task"]} من ${need.by}`,
      body: customer ?? "افتحها عشان تقراها",
      ...rest,
    };
  }
  if (need.kind === "announcement") return { title: "إعلان من الإدارة", body: short(need.title), ...rest };
  const title = need.kind === "reminder" ? `فكّرني: ${customer}` : (customer ?? COMPANY);
  return { title, body: short(need.discreet ?? need.title), ...rest };
}
/** Of a private conversation. The last message of each stays on the screen. */
export const letterOfMessage = (m: { by: string; text: string; roomId: string }): Letter => ({
  title: m.by,
  body: short(m.text),
  href: `/chat/${m.roomId}`,
  tag: `chat:${m.roomId}`,
});

/** After a night or a weekend one says it all. */
const AT_ONCE = 3;
export const bundled = (letters: Letter[]): Letter[] =>
  letters.length <= AT_ONCE
    ? letters
    : [
        {
          title: `${things(letters.length)} مستنياك`,
          body: short([...new Set(letters.map((l) => l.title))].join("، ")),
          href: "/board",
          tag: "summary",
        },
      ];

export const TEST_LETTER: Letter = {
  title: COMPANY,
  body: "تمام، الإشعارات هتوصل على الجهاز ده.",
  href: "/board",
  tag: "test",
  always: true,
};
