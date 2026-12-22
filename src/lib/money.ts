import { latinDigits } from "./arabic";

/** "1,250.50" to 125050 piasters without ever going through a float. */
export function parsePounds(input: string): number | null {
  const m = /^(\d+)(?:\.(\d{1,2}))?$/.exec(
    latinDigits(input)
      .replace(/[,،٬\s]/g, "")
      .replace("٫", "."),
  );
  if (!m) return null;
  const piasters = Number(m[1]) * 100 + Number((m[2] ?? "").padEnd(2, "0"));
  return Number.isSafeInteger(piasters) ? piasters : null;
}

export function formatPounds(piasters: number): string {
  const pounds = Math.trunc(piasters / 100);
  const rest = Math.abs(piasters % 100);
  return `${pounds.toLocaleString("en-US")}${rest ? `.${String(rest).padStart(2, "0")}` : ""}`;
}
