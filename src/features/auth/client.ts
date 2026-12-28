import { createAuthClient } from "better-auth/client";
import { twoFactorClient } from "better-auth/client/plugins";

// The default plugin reloads the page whenever a callbackURL is sent, which cuts the sign-in animation.
// We send callbackURL only so it ends up in the verification email.
export const authClient = createAuthClient({ disableDefaultFetchPlugins: true, plugins: [twoFactorClient()] });

const MESSAGES: Record<string, string> = {
  INVALID_EMAIL_OR_PASSWORD: "البريد أو كلمة المرور مش صح.",
  EMAIL_NOT_VERIFIED: "بريدك لسه ما اتأكدش. بعتنالك رسالة جديدة، دوس على اللينك اللي فيها.",
  ACCOUNT_DISABLED: "الحساب ده مش مفعّل. كلّم مديرك.",
  PASSWORD_COMPROMISED: "كلمة المرور دي ظهرت في تسريبات على الإنترنت. اختار واحدة تانية.",
  PASSWORD_TOO_SHORT: "كلمة المرور لازم تكون 8 حروف على الأقل.",
  PASSWORD_TOO_LONG: "كلمة المرور طويلة زيادة. أقصى حاجة 128 حرف.",
  INVALID_NAME: "اكتب اسمك بالكامل، من 3 لـ 80 حرف.",
  USER_ALREADY_EXISTS: "البريد ده متسجل قبل كده. سجّل دخولك.",
  USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL: "البريد ده متسجل قبل كده. سجّل دخولك.",
  INVALID_EMAIL: "البريد مش مكتوب صح.",
  INVALID_PASSWORD: "كلمة المرور مش صح.",
  TOTP_ALREADY_ENABLED: "الدخول بخطوتين شغال على حسابك بالفعل. حدّث الصفحة.",
  INVALID_CODE: "الكود مش صح أو وقته خلص. اكتب اللي ظاهر دلوقتي في التطبيق.",
  INVALID_BACKUP_CODE: "الكود الاحتياطي ده مش صح، أو استخدمته قبل كده.",
  INVALID_TWO_FACTOR_COOKIE: "الوقت خلص. اكتب بريدك وكلمة مرورك تاني.",
  TOO_MANY_ATTEMPTS_REQUEST_NEW_CODE: "محاولات كتير غلط. اكتب بريدك وكلمة مرورك تاني.",
  ACCOUNT_TEMPORARILY_LOCKED: "محاولات كتير غلط، فالدخول وقف ربع ساعة. جرّب بعدها.",
  INVALID_TOKEN: "اللينك ده انتهى. اطلب واحد جديد.",
};

export function authMessage(error: { code?: string; status?: number }): string {
  const known = MESSAGES[error.code ?? ""];
  if (known) return known;
  return error.status === 429 ? "محاولات كتير. استنى شوية وجرّب تاني." : "حصلت مشكلة. جرّب تاني.";
}
/** The password has to be typed again before another code is of any use. */
export const mustStartOver = (error: { code?: string }) =>
  error.code === "INVALID_TWO_FACTOR_COOKIE" || error.code === "TOO_MANY_ATTEMPTS_REQUEST_NEW_CODE";
