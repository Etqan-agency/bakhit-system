import { execFileSync } from "node:child_process";
import { Client } from "pg";
import { testEnv } from "./env";

/** A fresh `crm_test` database with every migration and the seed. The development database is never touched. */
export default async function setup() {
  const admin = new Client({
    connectionString: Object.assign(new URL(testEnv.DATABASE_URL), { pathname: "/postgres" }).href,
  });
  await admin.connect();
  await admin.query("drop database if exists crm_test with (force)");
  await admin.query("create database crm_test");
  await admin.end();
  for (const script of ["scripts/migrate.ts", "scripts/seed.ts"]) {
    const env = { ...process.env, ...testEnv, NODE_ENV: "test" as const };
    execFileSync("node_modules/.bin/tsx", [script], { env, stdio: ["ignore", "ignore", "inherit"] });
  }
}
