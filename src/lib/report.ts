import { formatMonth } from "./dates";

export type ReportText = { performance: string; workDone: string; recommendations: string };

/** What a monthly report consists of: the title, and a hint for whoever writes it */
export const REPORT_PARTS: [keyof ReportText, string, string][] = [
  ["performance", "الأداء", "الظهور والمكالمات وطلبات الاتجاهات والتقييمات، مقارنة بالشهر اللي قبله"],
  ["workDone", "الأعمال اللي اتنفذت", "اللي اتعمل على الملف خلال الشهر"],
  ["recommendations", "التوصيات", "المقترح للشهر الجاي"],
];

/** BR-17: the only text the system prepares for a customer. It holds these three parts and nothing internal. */
export const reportLetter = (customer: string, period: string, text: ReportText) =>
  [
    `تقرير ${formatMonth(period)} - ${customer}`,
    ...REPORT_PARTS.filter(([key]) => text[key]).map(([key, title]) => `*${title}*\n${text[key]}`),
  ].join("\n\n");
