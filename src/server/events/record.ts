import type { EventData, EventType } from "@/lib/events";
import type { Tx } from "../db";
import { events } from "../db/schema";
import { announce } from "../live";

/** Takes a transaction, not `db`, so an event can never outlive or miss the change it describes. */
export async function recordEvent<K extends EventType>(
  tx: Tx,
  entry: { type: K; data: EventData[K]; actorId: string | null; customerId?: string; at?: Date },
) {
  await tx.insert(events).values(entry);
  await announce(tx, { k: "change" });
}
