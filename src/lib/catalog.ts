/** The lists the general manager edits. `needed`: work stops when nothing in it is on. */
export const CATALOG = {
  services: { title: "الخدمات", note: "اللي بتقدموه للعملاء", needed: true },
  plans: { title: "الخطط", note: "مدة الاشتراك بتتحدد مرة واحدة وقت الإضافة", needed: true },
  tasks: { title: "المهام الجاهزة", note: "بتظهر للتشغيل وهو بيضيف مهمة", needed: false },
  requirements: { title: "متطلبات التجهيز", note: "بتتطلب من كل عميل جديد أول ما الصفقة تتكسب", needed: false },
  reasons: { title: "أسباب الخسارة", note: "المندوب بيختار منها وهو بيقفل صفقة خاسرة", needed: true },
} as const;
export type CatalogName = keyof typeof CATALOG;
