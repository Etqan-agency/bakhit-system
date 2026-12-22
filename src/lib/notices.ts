import { formatDay, formatMonth } from "./dates";
import { days, issues } from "./plural";

/** What reaches a colleague because of someone else's work, or the clock. Add here first, then send it. */
export type NoticeData = {
  "issue.assigned": { by: string; titles: string[] };
  "issue.reopened": { by: string; title: string };
  "issue.solved": { by: string; title: string; left: number };
  /** `milestone` and `endsOn` say which of the three warnings this is, so each one is sent once */
  "renewal.due": { subscriptionId: string; milestone: number; endsOn: string; left: number };
  "subscription.changed": { by: string; reason: string };
  "subscription.renewed": { by: string; endsOn: string };
  "report.ready": { by: string; period: string };
  "report.returned": { by: string; period: string; note: string };
};
export type NoticeType = keyof NoticeData;

const sentences: { [K in NoticeType]: (d: NoticeData[K]) => string } = {
  "issue.assigned": (d) => `${d.by} سلّمك: ${d.titles.join("، ")}`,
  "issue.reopened": (d) => `«${d.title}» رجعت تاني، وفتحها ${d.by}`,
  "issue.solved": (d) => `${d.by} حل «${d.title}»${d.left ? `، ولسه فاضل ${issues(d.left)}` : ""}`,
  "renewal.due": (d) => `الاشتراك ${d.left ? `فاضل عليه ${days(d.left)}` : "بيخلص النهارده"}. كلّم العميل على التجديد`,
  "subscription.changed": (d) => `${d.by} غيّر تواريخ الاشتراك: ${d.reason}`,
  "subscription.renewed": (d) => `${d.by} جدّد الاشتراك لحد ${formatDay(new Date(d.endsOn), true)}. كمّل الشغل`,
  "report.ready": (d) => `تقرير ${formatMonth(d.period)} جاهز للمراجعة، كتبه ${d.by}`,
  "report.returned": (d) => `${d.by} رجّعلك تقرير ${formatMonth(d.period)}: ${d.note}`,
};

export function describeNotice(type: string, data: unknown): string {
  const sentence = sentences[type as NoticeType] as ((d: unknown) => string) | undefined;
  return sentence ? sentence(data) : type;
}
/** The tab of the customer file that a notice is about */
export const noticeTab = (type: string) => (type.startsWith("issue.") ? "issues" : "subscription");
