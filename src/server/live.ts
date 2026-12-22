import { sql } from "drizzle-orm";
import { Client } from "pg";
import { type Actor, can } from "@/lib/policy";
import type { Tx } from "./db";
import { env } from "./env";

/**
 * Tells open browsers that something is worth loading again. A hint never carries content: what a person gets
 * to see is decided when the page loads it, like always.
 */
type Change = { k: "change" };
type InRoom = { k: "room"; id: string };
type Waiting = { k: "needs"; to: string[] };
/** Whoever made the change hears it too: they may have another tab open, or have reloaded while it was being saved. */
export type Hint = Change | InRoom | Waiting;

const CHANNEL = "crm_live";
/** Delivered when the transaction commits, and never when it rolls back. Works from the worker too. */
export const announce = (tx: Tx, hint: Hint) => tx.execute(sql`select pg_notify(${CHANNEL}, ${JSON.stringify(hint)})`);

type Listener = { actor: Actor; tell: (kind: Hint["k"]) => void };
type Hub = {
  listeners: Set<Listener>;
  connected: boolean;
  /** the latest hint, or the moment it started to listen: what came before is unknown */
  changedAt: number;
};
// One connection per process, kept across hot reloads in development.
const holder = globalThis as unknown as { crmLive?: Hub };
holder.crmLive ??= { listeners: new Set(), connected: false, changedAt: 0 };
const hub = holder.crmLive;

/** Who may see this room */
type Readers = (roomId: string) => Promise<Set<string>>;

async function deliver(hint: Hint, readers: Readers) {
  hub.changedAt = Date.now();
  const online = [...hub.listeners];
  const tell = (test: (a: Actor) => boolean) => {
    for (const l of online) if (test(l.actor)) l.tell(hint.k);
  };
  if (hint.k === "change") return tell(() => true);
  if (hint.k === "needs") return tell((a) => hint.to.includes(a.id));
  if (!online.length) return;
  const allowed = await readers(hint.id);
  tell((a) => allowed.has(a.id));
}

async function listen(readers: Readers) {
  if (hub.connected) return;
  hub.connected = true;
  const client = new Client({ connectionString: env.DATABASE_URL, keepAlive: true });
  let lost = false;
  const again = () => {
    if (lost) return;
    lost = true;
    client.end().catch(() => {});
    setTimeout(() => {
      hub.connected = false;
      listen(readers);
    }, 2_000);
  };
  client.on("error", again);
  client.on("end", again);
  client.on("notification", ({ payload }) => {
    if (payload) deliver(JSON.parse(payload), readers).catch((error) => console.error("[live]", error));
  });
  try {
    await client.connect();
    await client.query(`listen ${CHANNEL}`);
    hub.changedAt = Date.now();
    // Whatever happened before this moment was missed, so everyone who is waiting loads again.
    for (const l of hub.listeners) l.tell("change");
  } catch (error) {
    console.error("[live]", error);
    again();
  }
}

/**
 * `since`: when the page was loaded. What changed between then and now would otherwise never reach it.
 * Returns the way to stop.
 */
export function subscribe(listener: Listener, readers: Readers, since = Date.now()) {
  if (!can(listener.actor, "chat.use")) return () => {};
  hub.listeners.add(listener);
  if (since <= hub.changedAt) listener.tell("change");
  listen(readers);
  return () => {
    hub.listeners.delete(listener);
  };
}
