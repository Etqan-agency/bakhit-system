import { type Action, type Actor, can } from "@/lib/policy";

/** A refusal the user should read. Anything else that throws is a bug and stays generic. */
export class DomainError extends Error {}

export function assertCan<K extends Action>(
  actor: Actor,
  action: K,
  ...args: Parameters<typeof can<K>> extends [Actor, K, ...infer R] ? R : never
) {
  if (!can(actor, action, ...(args as never))) throw new DomainError("مش من صلاحياتك تعمل الخطوة دي.");
}
