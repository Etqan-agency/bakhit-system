const rule = new Intl.PluralRules("ar");
/** one, two, 3 to 10, 11 and up */
type Forms = readonly [one: string, two: string, few: string, many: string];

export function counted(n: number, [one, two, few, many]: Forms): string {
  const form = rule.select(n);
  if (form === "one") return one;
  if (form === "two") return two;
  return `${n} ${form === "few" ? few : many}`;
}

export const days = (n: number) => counted(n, ["يوم", "يومين", "أيام", "يوم"]);
export const tasks = (n: number) => counted(n, ["مهمة واحدة", "مهمتين", "مهام", "مهمة"]);
export const requirements = (n: number) => counted(n, ["متطلب واحد", "متطلبين", "متطلبات", "متطلب"]);
export const issues = (n: number) => counted(n, ["مشكلة واحدة", "مشكلتين", "مشكلات", "مشكلة"]);
export const payments = (n: number) => counted(n, ["دفعة واحدة", "دفعتين", "دفعات", "دفعة"]);
export const branches = (n: number) => counted(n, ["فرع واحد", "فرعين", "فروع", "فرع"]);
export const customers = (n: number) => counted(n, ["عميل واحد", "عميلين", "عملاء", "عميل"]);
export const rooms = (n: number) => counted(n, ["محادثة واحدة", "محادثتين", "محادثات", "محادثة"]);
export const people = (n: number) => counted(n, ["واحد", "اتنين", "أفراد", "فرد"]);
export const deals = (n: number) => counted(n, ["صفقة واحدة", "صفقتين", "صفقات", "صفقة"]);
export const applicants = (n: number) => counted(n, ["طلب انضمام واحد", "طلبين انضمام", "طلبات انضمام", "طلب انضمام"]);
export const renewals = (n: number) => counted(n, ["تجديد واحد", "تجديدين", "تجديدات", "تجديد"]);
export const reports = (n: number) => counted(n, ["تقرير واحد", "تقريرين", "تقارير", "تقرير"]);
export const waiting = (n: number) => counted(n, ["ملاحظة واحدة", "ملاحظتين", "ملاحظات", "ملاحظة"]);
export const announcements = (n: number) => counted(n, ["إعلان واحد", "إعلانين", "إعلانات", "إعلان"]);
export const reminders = (n: number) => counted(n, ["تذكير واحد", "تذكيرين", "تذكيرات", "تذكير"]);
export const notices = (n: number) => counted(n, ["إشعار واحد", "إشعارين", "إشعارات", "إشعار"]);
export const things = (n: number) => counted(n, ["حاجة واحدة", "حاجتين", "حاجات", "حاجة"]);
export const codes = (n: number) =>
  counted(n, ["كود احتياطي واحد", "كودين احتياطيين", "أكواد احتياطية", "كود احتياطي"]);
export const devices = (n: number) => counted(n, ["جهاز واحد", "جهازين", "أجهزة", "جهاز"]);
export const employees = (n: number) => counted(n, ["موظف واحد", "موظفين", "موظفين", "موظف"]);
