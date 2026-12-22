/** Plays the company website: sends one made-up request to the running app. */
import { env } from "../src/server/env";

const digits = String(Math.floor(Math.random() * 1e8)).padStart(8, "0");
const lead = {
  name: `مطعم التجربة ${digits.slice(-3)}`,
  contactName: "منى الشافعي",
  phone: `010${digits}`,
  email: "owner@example.com",
  service: "إدارة الحساب والسمعة",
  branches: [
    { name: "فرع المعادي", city: "القاهرة" },
    { name: "فرع سموحة", city: "الإسكندرية" },
  ],
  message: "عندنا فرعين ومحتاجين عرض سعر للإدارة الشهرية.",
};
const response = await fetch(new URL("/api/leads", env.APP_URL), {
  method: "POST",
  headers: { Authorization: `Bearer ${env.LEADS_TOKEN}`, "Content-Type": "application/json" },
  body: JSON.stringify(lead),
});
console.log(response.status, await response.text(), `\n${lead.name} · ${lead.phone}`);
