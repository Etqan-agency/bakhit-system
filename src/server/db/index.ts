import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import { env } from "../env";
import * as schema from "./schema";

// Reuse one pool across hot reloads in development.
const holder = globalThis as unknown as { crmPool?: Pool };
export const pool = holder.crmPool ?? new Pool({ connectionString: env.DATABASE_URL, max: 10 });
// An idle connection that the database closes reports it here. Without a listener that ends the whole process: the worker
// stopped for good when Postgres restarted. The pool opens a new connection by itself.
if (!pool.listenerCount("error")) pool.on("error", (error) => console.error("[db]", error.message));
if (process.env.NODE_ENV !== "production") holder.crmPool = pool;

export const db = drizzle({ client: pool, schema, casing: "snake_case" });
export type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
export type Db = typeof db | Tx;
