import { bigint, timestamp, uuid } from "drizzle-orm/pg-core";

export const id = () => uuid().primaryKey().defaultRandom();
export const ts = () => timestamp({ withTimezone: true });
export const createdAt = () => timestamp({ withTimezone: true }).notNull().defaultNow();
/** Money is always an integer number of piasters. Never a float. */
export const piasters = () => bigint({ mode: "number" });
