import { FUNCTION, type JobFunction, LEVEL, type Level, SLOT, type Slot } from "./labels";
import { type Actor, type CustomerRef, can } from "./policy";

/**
 * "الصلاحيات", read out of the policy itself by asking it. The page can never say something the system does not do.
 */
export type Reach = "all" | "department" | "own" | "none";
export const REACH: Record<Reach, string> = {
  all: "كل الشركة",
  department: "قسمه",
  own: "اللي معاه",
  none: "لا",
};

const someone = (level: Level, functions: JobFunction[] = []): Actor => ({
  id: "me",
  name: "",
  email: "",
  status: "active",
  level,
  departmentId: level === "gm" ? null : "mine",
  functions,
});
const customer = (id: string, departmentId: string): CustomerRef => ({
  owners: (Object.keys(SLOT) as Slot[]).map((slot) => ({ id, slot, departmentId })),
  departmentIds: [departmentId],
  vacant: [],
});
/** The widest one that is allowed */
const widest = (ask: (where: { id: string; departmentId: string }) => boolean, own = true): Reach =>
  ask({ id: "stranger", departmentId: "other" })
    ? "all"
    : ask({ id: "colleague", departmentId: "mine" })
      ? "department"
      : own && ask({ id: "me", departmentId: "elsewhere" })
        ? "own"
        : "none";
const customers =
  (
    action:
      | "customer.read"
      | "customer.update"
      | "customer.assign"
      | "operations.request"
      | "account.manage"
      | "payments.read"
      | "payments.confirm",
  ) =>
  (a: Actor) =>
    widest(({ id, departmentId }) => can(a, action, customer(id, departmentId)));
const people =
  (action: "user.view_board" | "user.manage" | "user.promote" | "leave.manage" | "time.correct") => (a: Actor) =>
    widest(({ id, departmentId }) => can(a, action, { id, departmentId, level: "employee" }), false);
const whole = (yes: boolean): Reach => (yes ? "all" : "none");

const RULES: [label: string, reach: (a: Actor) => Reach][] = [
  ["يشوف العملاء وملفاتهم", customers("customer.read")],
  ["يعدّل ويسجّل على العميل", customers("customer.update")],
  ["يوزّع العملاء على الموظفين", customers("customer.assign")],
  ["يطلب مهام ويرفع مشكلات", customers("operations.request")],
  ["يجدّد ويراجع التقارير", customers("account.manage")],
  ["يشوف المستحق من الفلوس", customers("payments.read")],
  ["يأكد استلام الفلوس", customers("payments.confirm")],
  ["يشوف شغل الفريق", (a) => (can(a, "team.read") ? (a.level === "gm" ? "all" : "department") : "none")],
  ["يفتح لوحة موظف", people("user.view_board")],
  ["يعدّل موظف أو يوقفه", people("user.manage")],
  ["يسجّل الإجازات", people("leave.manage")],
  ["يشوف ساعات الشغل", (a) => widest((who) => can(a, "time.read", { ...who, level: "employee" }))],
  ["يصحّح ساعات الشغل", people("time.correct")],
  ["يدعو موظفين", (a) => widest(({ departmentId }) => can(a, "user.invite", { departmentId }), false)],
  ["يغيّر الصلاحية أو القسم", people("user.promote")],
  ["يفتح استثناء في الاشتراك", (a) => whole(can(a, "subscription.make_exception"))],
  ["يعمل مجموعة محادثة", (a) => whole(can(a, "chat.create_group"))],
  ["يمسح رسالة كتبها غيره", (a) => whole(can(a, "chat.moderate"))],
  ["يشوف أرقام الشركة", (a) => whole(can(a, "company.read"))],
  ["يغيّر إعدادات السيستم", (a) => whole(can(a, "settings.manage"))],
];
export const LEVELS = Object.keys(LEVEL) as Level[];
export const reaches = () =>
  RULES.map(([label, reach]) => ({ label, by: LEVELS.map((level) => reach(someone(level))) }));

/** What each job adds, for a plain employee */
export const jobs = () =>
  (Object.keys(FUNCTION) as JobFunction[]).map((f) => {
    const a = someone("employee", [f]);
    const takes = (Object.keys(SLOT) as Slot[]).filter((slot) => can(a, "slot.claim", { slot }));
    return {
      job: FUNCTION[f],
      adds: [
        can(a, "customer.create") && "يضيف عملاء جداد، والمدير بيوزّع عليه",
        takes.length > 0 && `يستلم بنفسه: ${takes.map((s) => SLOT[s]).join("، ")}`,
        can(a, "collections.read_all") && "يشوف كل المستحق ويأكد استلام الفلوس",
        can(a, "announcement.post") && "ينزّل إعلان لكل الشركة",
      ].filter((v) => v !== false),
    };
  });
