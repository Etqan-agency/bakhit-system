import { formatDay, formatMonth } from "./dates";
import { customers, days, deals, issues } from "./plural";

/** What reaches a colleague because of someone else's work, or the clock. Add here first, then send it. */
export type NoticeData = {
  /** `count` when one decision handed over several customers at once */
  "customer.assigned": { by: string; count: number };
  "deals.quiet": { day: string; count: number };
  /** `messageId`: the notice changes and goes with the message */
  "chat.mention": { by: string; roomId: string; messageId: string; text: string };
  /** to whoever published the announcement */
  "chat.reply": { by: string; roomId: string; messageId: string; text: string };
  "chat.added": { by: string; roomId: string; name: string };
  "note.replied": { by: string; note: string; reply: string | null };
  nudge: { by: string; text: string | null };
  "leave.added": { by: string; startsOn: string; endsOn: string; substitute: string | null };
  "leave.cover": { name: string; startsOn: string; endsOn: string };
  /** `early`: it had begun, and the days that were taken stay */
  "leave.removed": { by: string; startsOn: string; endsOn: string; early: boolean };
  "leave.uncovered": { name: string; startsOn: string; endsOn: string; early: boolean };
  /** a customer who is already ours */
  "lead.repeated": Record<string, never>;
  /** `waited` null: several at once, and `what` says how many. `leads`: may open the list of all of them. */
  "deadline.passed": { what: string; waited: string | null; who: string | null; leads: boolean };
  "time.forgotten": { day: string; at: string };
  "time.corrected": { by: string; day: string; before: string | null; after: string | null; reason: string };
  "security.reset": { by: string | null };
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

const span = (d: { startsOn: string; endsOn: string }) =>
  d.startsOn === d.endsOn
    ? `يوم ${formatDay(new Date(d.startsOn))}`
    : `من ${formatDay(new Date(d.startsOn))} لـ ${formatDay(new Date(d.endsOn))}`;
const sentences: { [K in NoticeType]: (d: NoticeData[K]) => string } = {
  "customer.assigned": (d) => `${d.by} سلّمك ${d.count > 1 ? customers(d.count) : "العميل ده"}`,
  "deals.quiet": (d) => `${deals(d.count)} محدش كلّم أصحابها من فترة. ابدأ بيها النهارده`,
  "chat.mention": (d) => `${d.by} أشارلك: ${d.text}`,
  "chat.reply": (d) => `${d.by} رد على إعلانك: ${d.text}`,
  "chat.added": (d) => `${d.by} ضافك لمجموعة «${d.name}»`,
  "note.replied": (d) => (d.reply ? `${d.by} رد على «${d.note}»: ${d.reply}` : `${d.by} خلّص «${d.note}»`),
  nudge: (d) => (d.text ? `${d.by} بيفكّرك: ${d.text}` : `${d.by} بيفكّرك تبص على شغل النهارده`),
  "leave.added": (d) => `${d.by} سجّل إجازتك ${span(d)}${d.substitute ? `، وبديلك ${d.substitute}` : ""}`,
  "leave.cover": (d) => `إنت بديل ${d.name} ${span(d)}. شغله هيظهر عندك وقتها`,
  "leave.removed": (d) => (d.early ? `${d.by} أنهى إجازتك ${span(d)} بدري` : `${d.by} لغى إجازتك ${span(d)}`),
  "leave.uncovered": (d) =>
    `إجازة ${d.name} ${span(d)} ${d.early ? "خلصت بدري" : "اتلغت"}، فشغله ${d.early ? "رجعله" : "هيفضل معاه"}`,
  "lead.repeated": () => "العميل ده بعت طلب جديد من الموقع. كلّمه وشوف محتاج إيه",
  "deadline.passed": (d) =>
    d.waited
      ? `عدّى وقته: ${d.what}${d.who ? `، مع ${d.who}` : ""}. بقاله ${d.waited}`
      : `${d.what} عدّت الوقت المسموح ${d.leads ? "عند فريقك" : "معاك"}`,
  "time.forgotten": (d) =>
    `نسيت تسجّل انصراف يوم ${formatDay(new Date(d.day))}، فاتقفل الساعة ${d.at}. لو مش مظبوط قول لمديرك يصلّحه`,
  "time.corrected": (d) =>
    `${d.by} عدّل وقتك يوم ${formatDay(new Date(d.day))}: ${d.after ? `بقى ${d.after}` : `شال ${d.before}`}. السبب: ${d.reason}`,
  "security.reset": (d) => `${d.by ?? "السيستم"} صفّر الدخول بخطوتين لحسابك. شغّله تاني من «الأمان» في قائمة الحساب`,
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
/** For a screen others may see, when the sentence quotes an internal note (BR-17) */
export const discreetNotice = (type: string, data: Record<string, unknown>): string | undefined =>
  type === "note.replied" ? `${data.by} رد على ملاحظتك` : undefined;
/** Where to go to act on it */
export function noticeHref(type: string, data: Record<string, unknown>, customerId: string | null): string {
  if (typeof data.roomId === "string") return `/chat/${data.roomId}`;
  if (type === "nudge" || type.startsWith("leave.") || type.startsWith("security.")) return "/board";
  if (type.startsWith("time.")) return `/board/time?week=${data.day}`;
  if (type === "deadline.passed" && !customerId) return data.leads ? "/board/late" : "/board";
  if (type === "deals.quiet") return "/pipeline/sales";
  if (!customerId) return "/customers";
  if (type.startsWith("issue.")) return `/customers/${customerId}?tab=issues`;
  if (/^(renewal|subscription|report)\./.test(type)) return `/customers/${customerId}?tab=subscription`;
  return `/customers/${customerId}`;
}
