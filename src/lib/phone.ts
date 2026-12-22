import { latinDigits } from "./arabic";

/** Egyptian numbers in any common spelling to E.164. Other countries must start with + or 00. */
export function toE164(input: string): string | null {
  let digits = latinDigits(input).replace(/[^\d+]/g, "");
  if (digits.startsWith("00")) digits = `+${digits.slice(2)}`;
  if (digits.startsWith("+")) {
    if (digits.startsWith("+20")) return egyptian(digits.slice(3));
    return /^\+[1-9]\d{7,14}$/.test(digits) ? digits : null;
  }
  if (/^20\d{9,10}$/.test(digits)) return egyptian(digits.slice(2));
  return digits.startsWith("0") ? egyptian(digits.slice(1)) : null;
}

/** National number without the leading zero: mobile 1[0125]xxxxxxxx, or a landline. */
function egyptian(national: string): string | null {
  const mobile = /^1[0125]\d{8}$/;
  const landline = /^(?:[23]\d{8}|[4-9]\d{8})$/;
  return mobile.test(national) || landline.test(national) ? `+20${national}` : null;
}

export function displayPhone(e164: string): string {
  const m = /^\+20(1\d)(\d{4})(\d{4})$/.exec(e164);
  return m ? `0${m[1]} ${m[2]} ${m[3]}` : e164;
}
