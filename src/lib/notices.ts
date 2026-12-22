import { issues } from "./plural";

/** What reaches a colleague because of someone else's work. Add here first, then send it. */
export type NoticeData = {
  "issue.assigned": { by: string; titles: string[] };
  "issue.reopened": { by: string; title: string };
  "issue.solved": { by: string; title: string; left: number };
};
export type NoticeType = keyof NoticeData;

const sentences: { [K in NoticeType]: (d: NoticeData[K]) => string } = {
  "issue.assigned": (d) => `${d.by} سلّمك: ${d.titles.join("، ")}`,
  "issue.reopened": (d) => `«${d.title}» رجعت تاني، وفتحها ${d.by}`,
  "issue.solved": (d) => `${d.by} حل «${d.title}»${d.left ? `، ولسه فاضل ${issues(d.left)}` : ""}`,
};

export function describeNotice(type: string, data: unknown): string {
  const sentence = sentences[type as NoticeType] as ((d: unknown) => string) | undefined;
  return sentence ? sentence(data) : type;
}
