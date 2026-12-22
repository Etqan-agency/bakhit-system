import { createAuthClient } from "better-auth/client";

// The default plugin reloads the page whenever a callbackURL is sent, which cuts the sign-in animation.
// We send callbackURL only so it ends up in the verification email.
export const authClient = createAuthClient({ disableDefaultFetchPlugins: true });

const MESSAGES: Record<string, string> = {
  INVALID_EMAIL_OR_PASSWORD: "البريد أو كلمة المرور مش صح.",
  EMAIL_NOT_VERIFIED: "بريدك لسه ما اتأكدش. بعتنالك رسالة جديدة، دوس على اللينك اللي فيها.",
  ACCOUNT_DISABLED: "الحساب ده مش مفعّل. كلّم مديرك.",
  PASSWORD_COMPROMISED: "كلمة المرور دي ظهرت في تسريبات على الإنترنت. اختار واحدة تانية.",
  PASSWORD_TOO_SHORT: "كلمة المرور لازم تكون 8 حروف على الأقل.",
  USER_ALREADY_EXISTS: "البريد ده متسجل قبل كده. سجّل دخولك.",
  USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL: "البريد ده متسجل قبل كده. سجّل دخولك.",
  INVALID_EMAIL: "البريد مش مكتوب صح.",
  INVALID_TOKEN: "اللينك ده انتهى. اطلب واحد جديد.",
};

export function authMessage(error: { code?: string; status?: number }): string {
  if (error.status === 429) return "محاولات كتير. استنى شوية وجرّب تاني.";
  return MESSAGES[error.code ?? ""] ?? "حصلت مشكلة. جرّب تاني.";
}
