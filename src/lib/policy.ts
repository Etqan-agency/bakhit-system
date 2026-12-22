import type { JobFunction, Level } from "./labels";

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
};

type Person = { id: string; departmentId: string | null };
type Applicant = { isCompanyEmail: boolean; emailVerified: boolean };
/** `departmentIds`: the departments of its owners plus the one responsible for its stage */
type CustomerRef = { ownerIds: string[]; departmentIds: string[] };

type Resources = {
  "user.approve": Applicant;
  "user.manage": Person;
  "user.view_board": Person;
  "user.invite": { departmentId: string };
  "team.read": undefined;
  "settings.manage": undefined;
  "customer.read": CustomerRef;
  "customer.update": CustomerRef;
  "customer.assign": CustomerRef;
  "onboarding.claim": undefined;
  "operations.claim": undefined;
  "issue.claim": undefined;
  "subscription.make_exception": undefined;
  "collections.read_all": undefined;
  "chat.create_group": undefined;
  "announcement.post": undefined;
};
export type Action = keyof Resources;

const isGm = (a: Actor) => a.level === "gm";
const has = (a: Actor, ...fns: JobFunction[]) => fns.some((f) => a.functions.includes(f));
const manages = (a: Actor, departmentId: string | null) =>
  isGm(a) || (a.level === "dept_manager" && departmentId !== null && a.departmentId === departmentId);
const managesAny = (a: Actor, ids: string[]) => isGm(a) || ids.some((id) => manages(a, id));
const seesDepartment = (a: Actor, ids: string[]) =>
  managesAny(a, ids) || (a.level === "dept_viewer" && a.departmentId !== null && ids.includes(a.departmentId));

const rules: { [K in Action]: (actor: Actor, resource: Resources[K]) => boolean } = {
  // Company addresses are vouched for by a department manager; anything else needs the general manager.
  "user.approve": (a, r) => r.emailVerified && (isGm(a) || (a.level === "dept_manager" && r.isCompanyEmail)),
  "user.manage": (a, r) => a.id !== r.id && manages(a, r.departmentId),
  "user.view_board": (a, r) => a.id !== r.id && manages(a, r.departmentId),
  "user.invite": (a, r) => manages(a, r.departmentId),
  "team.read": (a) => a.level !== "employee",
  "settings.manage": isGm,
  "customer.read": (a, r) => r.ownerIds.includes(a.id) || seesDepartment(a, r.departmentIds),
  "customer.update": (a, r) => r.ownerIds.includes(a.id) || managesAny(a, r.departmentIds),
  "customer.assign": (a, r) => managesAny(a, r.departmentIds),
  "onboarding.claim": (a) => has(a, "onboarding", "account_mgmt"),
  "operations.claim": (a) => has(a, "operations"),
  "issue.claim": (a) => has(a, "technical"),
  "subscription.make_exception": isGm,
  "collections.read_all": (a) => isGm(a) || has(a, "collections"),
  "chat.create_group": isGm,
  "announcement.post": (a) => isGm(a) || has(a, "management"),
};

type Args<K extends Action> = Resources[K] extends undefined ? [] : [resource: Resources[K]];

export function can<K extends Action>(actor: Actor, action: K, ...args: Args<K>): boolean {
  if (actor.status !== "active") return false;
  return rules[action](actor, args[0] as Resources[K]);
}
