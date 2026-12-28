import type { JobFunction, Level, Slot } from "./labels";

/**
 * The only place that decides who may do what. The server calls `assertCan` before every
 * change; the UI calls `can` just to hide what would be refused anyway.
 */
export type Actor = {
  id: string;
  name: string;
  email: string;
  status: "pending" | "active" | "disabled";
  level: Level;
  departmentId: string | null;
  functions: JobFunction[];
  /** signs in with a code from their phone as well */
  twoFactor?: boolean;
  /** colleagues on leave today who named this person their substitute: their customers are theirs too, meanwhile */
  covers?: string[];
  /** what those colleagues do. It opens the pages their work is on, and gives no right to claim more of it. */
  coverFunctions?: JobFunction[];
};

type Person = { id: string; departmentId: string | null; level: Level };
type Applicant = { isCompanyEmail: boolean; emailVerified: boolean };
export type CustomerRef = {
  owners: { id: string; slot: Slot; departmentId?: string | null }[];
  /** the departments of its owners plus those responsible for its stage */
  departmentIds: string[];
  /** slots it needs right now and nobody holds */
  vacant: Slot[];
};

type Resources = {
  "user.approve": Applicant;
  "user.manage": Person;
  "user.view_board": Person;
  "user.promote": Person;
  "leave.manage": Person;
  "user.invite": { departmentId: string };
  "time.track": undefined;
  "time.team": undefined;
  "time.read": Person;
  "time.correct": Person;
  "company.read": undefined;
  "team.read": undefined;
  "settings.manage": undefined;
  "customer.read": CustomerRef;
  "customer.update": CustomerRef;
  "customer.assign": CustomerRef;
  "customer.create": undefined;
  "slot.claim": { slot: Slot };
  "onboarding.manage": CustomerRef;
  "operations.request": CustomerRef;
  "operations.work": CustomerRef;
  "issue.work": CustomerRef;
  "account.manage": CustomerRef;
  "payments.read": CustomerRef;
  "payments.remind": CustomerRef;
  "payments.confirm": CustomerRef;
  "subscription.make_exception": undefined;
  "collections.read_all": undefined;
  "chat.use": undefined;
  "chat.create_group": undefined;
  "chat.moderate": undefined;
  "announcement.post": undefined;
};
export type Action = keyof Resources;

/** Who is qualified to fill each slot */
export const SLOT_FUNCTIONS: Record<Slot, JobFunction[]> = {
  sales: ["sales"],
  onboarding: ["onboarding", "account_mgmt"],
  account_manager: ["account_mgmt"],
  operations: ["operations"],
  technical: ["technical"],
};

/** Who may ask the customer for something: operations can notice a gap, but these people do the asking. */
export const CARETAKERS: Slot[] = ["onboarding", "account_manager"];
/** Who follows what the customer owes */
export const PAYMENT_SLOTS: Slot[] = ["sales", "account_manager"];
/** Who may ask operations for something: a new task, or a technical issue */
export const REQUESTERS: Slot[] = ["operations", "account_manager", "technical"];

const isGm = (a: Actor) => a.level === "gm";
const has = (a: Actor, ...fns: JobFunction[]) => fns.some((f) => a.functions.includes(f));
const manages = (a: Actor, departmentId: string | null) =>
  isGm(a) || (a.level === "dept_manager" && departmentId !== null && a.departmentId === departmentId);
/** Of two managers in one department, neither manages the other. */
const leads = (a: Actor, r: Person) =>
  isGm(a) || (manages(a, r.departmentId) && (r.level === "employee" || r.level === "dept_viewer"));
const managesAny = (a: Actor, ids: string[]) => isGm(a) || ids.some((id) => manages(a, id));
const seesDepartment = (a: Actor, ids: string[]) =>
  managesAny(a, ids) || (a.level === "dept_viewer" && a.departmentId !== null && ids.includes(a.departmentId));

/** Themselves, and whoever they stand in for today. The SQL twins use it as well. */
export const standsFor = (a: Actor) => [a.id, ...(a.covers ?? [])];
const holds = (a: Actor, r: CustomerRef, ...slots: Slot[]) =>
  r.owners.some((o) => standsFor(a).includes(o.id) && (!slots.length || slots.includes(o.slot)));

const collectsAll = (a: Actor) => isGm(a) || has(a, "collections");
const payers = (r: CustomerRef) =>
  r.owners.filter((o) => PAYMENT_SLOTS.includes(o.slot)).flatMap((o) => (o.departmentId ? [o.departmentId] : []));

// New sales leads are handed out by the manager, never picked.
const mayClaim = (a: Actor, slot: Slot) => slot !== "sales" && has(a, ...SLOT_FUNCTIONS[slot]);

const rules: { [K in Action]: (actor: Actor, resource: Resources[K]) => boolean } = {
  // Company addresses are vouched for by a department manager; anything else needs the general manager.
  "user.approve": (a, r) => r.emailVerified && (isGm(a) || (a.level === "dept_manager" && r.isCompanyEmail)),
  "user.manage": (a, r) => a.id !== r.id && leads(a, r),
  "user.view_board": (a, r) => a.id !== r.id && leads(a, r),
  // Who is a manager, and of what, is not decided inside the department.
  "user.promote": (a, r) => a.id !== r.id && isGm(a),
  "leave.manage": (a, r) => leads(a, r) || (a.id === r.id && a.level === "dept_manager"),
  "user.invite": (a, r) => manages(a, r.departmentId),
  "time.track": () => true,
  "time.team": (a) => a.level === "gm" || a.level === "dept_manager",
  "time.read": (a, r) => a.id === r.id || leads(a, r),
  // BR-22: nobody corrects their own hours, except the general manager, who has nobody above to ask.
  "time.correct": (a, r) => isGm(a) || (a.id !== r.id && leads(a, r)),
  "company.read": isGm,
  "team.read": (a) => a.level !== "employee",
  "settings.manage": isGm,
  // BR-05: whoever could claim it has to see it first. Once a colleague has it, it is theirs alone.
  "customer.read": (a, r) =>
    holds(a, r) || seesDepartment(a, r.departmentIds) || r.vacant.some((slot) => mayClaim(a, slot)),
  "customer.update": (a, r) => holds(a, r) || managesAny(a, r.departmentIds),
  "customer.assign": (a, r) => managesAny(a, r.departmentIds),
  // Only people who then get to see the customer: it starts in the sales stage.
  "customer.create": (a) => isGm(a) || has(a, "sales"),
  "slot.claim": (a, r) => mayClaim(a, r.slot),
  "onboarding.manage": (a, r) => holds(a, r, ...CARETAKERS) || managesAny(a, r.departmentIds),
  "operations.request": (a, r) => holds(a, r, ...REQUESTERS) || managesAny(a, r.departmentIds),
  // BR-11: whoever does the work closes it. Nobody has to approve.
  "operations.work": (a, r) => holds(a, r, "operations") || managesAny(a, r.departmentIds),
  "issue.work": (a, r) => holds(a, r, "technical") || managesAny(a, r.departmentIds),
  // Renewals and reports: the account manager is the only voice the customer hears.
  "account.manage": (a, r) => holds(a, r, "account_manager") || managesAny(a, r.departmentIds),
  // Collections staff need the money and the phone number, not the rest of the file.
  "payments.read": (a, r) => collectsAll(a) || holds(a, r, ...PAYMENT_SLOTS) || seesDepartment(a, payers(r)),
  "payments.remind": (a, r) => collectsAll(a) || holds(a, r, ...PAYMENT_SLOTS) || managesAny(a, payers(r)),
  // Whoever follows the customer does not also declare the money received, a manager with customers of their own included.
  "payments.confirm": (a, r) => collectsAll(a) || (managesAny(a, payers(r)) && !holds(a, r, ...PAYMENT_SLOTS)),
  // BR-07
  "subscription.make_exception": isGm,
  "collections.read_all": collectsAll,
  "chat.use": () => true,
  // BR-16
  "chat.create_group": isGm,
  // BR-27: taking out what somebody else wrote. Nobody rewrites it.
  "chat.moderate": isGm,
  "announcement.post": (a) => isGm(a) || has(a, "management"),
};

type Args<K extends Action> = Resources[K] extends undefined ? [] : [resource: Resources[K]];

export function can<K extends Action>(actor: Actor, action: K, ...args: Args<K>): boolean {
  if (actor.status !== "active") return false;
  return rules[action](actor, args[0] as Resources[K]);
}
