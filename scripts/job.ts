/**
 * Runs one of the worker's jobs right now, as if it were another day. For trying things out locally.
 * `pnpm job` lists them, `pnpm job renewals.alert 2027-01-15` runs one.
 */
import { z } from "zod";
import { cairoDay } from "../src/lib/dates";
import { pool } from "../src/server/db";
import { env } from "../src/server/env";
import { JOBS } from "../src/server/jobs";

const host = new URL(env.DATABASE_URL).hostname;
if (!["localhost", "127.0.0.1"].includes(host) || process.env.NODE_ENV === "production") {
  throw new Error(`Refusing to play with time: ${host} is not a local database.`);
}
const [name, today = cairoDay()] = process.argv.slice(2);
const job = JOBS.find((j) => j.name === name);
if (job && z.iso.date().safeParse(today).success) {
  console.log(`${job.name} (${today})`, await job.run(today));
} else {
  console.log("pnpm job <name> [YYYY-MM-DD]");
  console.table(JOBS.map(({ name, what, cron }) => ({ name, what, cron })));
}
await pool.end();
