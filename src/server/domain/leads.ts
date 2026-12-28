import { and, desc, eq, gte } from "drizzle-orm";
import { normalizeArabic } from "@/lib/arabic";
import type { Lead } from "@/lib/lead";
import { toE164 } from "@/lib/phone";
import { db } from "../db";
import { branches, contacts, customerServices, customers, deals, services, webLeads } from "../db/schema";
import { DomainError } from "../errors";
import { recordEvent } from "../events/record";
import { currentDeal, holdPhone, whoHears } from "./customers";
import { notify } from "./notices";
import { reopen } from "./sales";

/** Websites send a form again when they are unsure it arrived. */
const RESENT_WITHIN_MINUTES = 10;

/** A request from the website: a new customer, or one we know asking again. There is no actor: the system did it. */
export async function receiveLead(lead: Lead): Promise<"created" | "known" | "resent"> {
  const phone = toE164(lead.phone);
  if (!phone) throw new DomainError("phone is not a valid number");
  return db.transaction(async (tx) => {
    // Two requests from one number wait for each other, or both would find nobody and create a customer.
    await holdPhone(tx, phone);
    const [known] = await tx
      .select({ id: customers.id })
      .from(contacts)
      .innerJoin(customers, eq(customers.id, contacts.customerId))
      .where(eq(contacts.phone, phone))
      .orderBy(desc(customers.createdAt))
      .limit(1);
    if (known) {
      const customerId = known.id;
      await tx.select().from(customers).where(eq(customers.id, customerId)).for("update");
      const resent = await tx.$count(
        webLeads,
        and(
          eq(webLeads.customerId, customerId),
          eq(webLeads.payload, lead),
          gte(webLeads.receivedAt, new Date(Date.now() - RESENT_WITHIN_MINUTES * 60_000)),
        ),
      );
      if (resent) return "resent";
      await tx.insert(webLeads).values({ customerId, payload: lead });
      await recordEvent(tx, { type: "lead.repeated", actorId: null, customerId, data: {} });
      const deal = await currentDeal(tx, customerId);
      // An open deal is marked for its seller below. Nobody watches the sales board for a customer we already have.
      if (deal?.column === "won") {
        const data = {};
        await notify(tx, null, await whoHears(tx, customerId, "account_manager", "sales"), {
          type: "lead.repeated",
          customerId,
          data,
          important: true,
        });
      }
      if (deal?.column === "lost") await reopen(tx, deal, null);
      if (deal && deal.column !== "won") {
        await tx.update(deals).set({ needsFollowUp: true }).where(eq(deals.id, deal.id));
      }
      return "known";
    }

    const [customer] = await tx.insert(customers).values({ name: lead.name, source: "website" }).returning();
    if (!customer) throw new Error("Insert returned nothing.");
    const customerId = customer.id;
    await tx
      .insert(contacts)
      .values({ customerId, name: lead.contactName ?? lead.name, phone, email: lead.email, isPrimary: true });
    if (lead.branches.length) {
      await tx.insert(branches).values(lead.branches.map((b) => ({ customerId, name: b.name, city: b.city })));
    }
    // An unknown service, or one we stopped offering, stays readable in the original request.
    const wanted = lead.service && normalizeArabic(lead.service);
    const service = (await tx.select().from(services).where(eq(services.active, true))).find(
      (s) => wanted && (s.key === lead.service || normalizeArabic(s.name) === wanted),
    );
    if (service) await tx.insert(customerServices).values({ customerId, serviceId: service.id });
    await tx.insert(deals).values({ customerId, branchesCount: lead.branches.length || null });
    await tx.insert(webLeads).values({ customerId, payload: lead });
    await recordEvent(tx, { type: "customer.created", actorId: null, customerId, data: { source: "website" } });
    return "created";
  });
}
