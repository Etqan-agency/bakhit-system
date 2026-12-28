import { expect, test } from "vitest";
import { z } from "zod";
import { customerSearch, parseCustomerQuery } from "@/lib/customer-query";
import { inArabic, problemOf } from "@/lib/problem";

const says = (schema: z.ZodType, input: unknown) => {
  const parsed = schema.safeParse(input, { error: inArabic });
  return parsed.success ? null : problemOf(parsed.error.issues);
};

test("nobody reads a refusal in English", () => {
  const empty = z.literal("").transform(() => null);
  const number = z.string().transform((v, ctx) => {
    if (/^\d+$/.test(v)) return Number(v);
    ctx.addIssue({ code: "custom", message: "الرقم مش مكتوب صح." });
    return z.NEVER;
  });
  expect(says(z.union([empty, number]), "x")).toBe("الرقم مش مكتوب صح.");
  expect(says(z.union([empty, z.email("البريد مش مكتوب صح.")]), "x")).toBe("البريد مش مكتوب صح.");
  expect(says(z.object({ at: z.union([empty, number]) }), { at: "x" })).toBe("الرقم مش مكتوب صح.");
  expect(says(z.union([empty, number]), "")).toBeNull();
  expect(says(z.string().max(200), "x".repeat(201))).toBe("الكلام طويل زيادة. أقصى حاجة 200 حرف.");
  expect(says(z.string().max(200, "اختصر."), "x".repeat(201))).toBe("اختصر.");
  for (const wrong of [
    says(z.uuid(), "x"),
    says(z.array(z.string()).max(1), ["", ""]),
    says(z.union([z.uuid(), empty]), "x"),
  ]) {
    expect(wrong).toBe("راجع البيانات.");
  }
});

test("a very long search is cut, not ignored", () => {
  const query = parseCustomerQuery({ q: `  ${"س".repeat(150)}` });
  expect(query.q).toBe("س".repeat(100));
  expect(customerSearch(query)).toContain("q=");
  expect(parseCustomerQuery({ q: "\0مطعم\0" }).q).toBe("مطعم");
});
