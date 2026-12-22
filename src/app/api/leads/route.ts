import { createHash, timingSafeEqual } from "node:crypto";
import { leadSchema } from "@/lib/lead";
import { receiveLead } from "@/server/domain/leads";
import { env } from "@/server/env";
import { DomainError } from "@/server/errors";

const MAX_BYTES = 50_000;
const digest = (text: string) => createHash("sha256").update(text).digest();
const refuse = (error: string, status: number) => Response.json({ error }, { status });

/** Called by the website's server, never by a browser: the token must stay secret. Answers in English, for developers. */
export async function POST(request: Request) {
  const given = request.headers.get("authorization")?.replace(/^Bearer /, "") ?? "";
  if (!env.LEADS_TOKEN || !timingSafeEqual(digest(given), digest(env.LEADS_TOKEN))) {
    return refuse("missing or wrong token", 401);
  }
  const body = await request.text();
  if (body.length > MAX_BYTES) return refuse("too large", 413);
  let json: unknown;
  try {
    json = JSON.parse(body);
  } catch {
    return refuse("the body is not valid JSON", 400);
  }
  const lead = leadSchema.safeParse(json);
  if (!lead.success) {
    const issues = lead.error.issues.map((i) => `${i.path.join(".") || "body"}: ${i.message}`);
    return Response.json({ error: "invalid request", issues }, { status: 422 });
  }
  try {
    const outcome = await receiveLead(lead.data);
    return Response.json({ ok: true, outcome }, { status: outcome === "created" ? 201 : 200 });
  } catch (error) {
    if (error instanceof DomainError) return refuse(error.message, 422);
    throw error;
  }
}
