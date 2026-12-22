import { APIError, betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { nextCookies } from "better-auth/next-js";
import { haveIBeenPwned } from "better-auth/plugins/haveibeenpwned";
import { eq } from "drizzle-orm";
import { db } from "../db";
import { accounts, rateLimits, sessions, users, verifications } from "../db/schema";
import { acceptInvitation } from "../domain/people";
import { env } from "../env";
import { sendLetter } from "../mail";

export const auth = betterAuth({
  appName: "CRM عبدالله بخيت",
  baseURL: env.APP_URL,
  secret: env.AUTH_SECRET,
  database: drizzleAdapter(db, {
    provider: "pg",
    schema: { user: users, session: sessions, account: accounts, verification: verifications, rateLimit: rateLimits },
  }),
  advanced: { database: { generateId: "uuid" } },
  rateLimit: {
    storage: "database",
    // Limits are per IP and the whole office shares one. The default of 3 per 10 seconds would lock people out at 9 a.m.
    // The count only starts over after a quiet `window`, so a long one adds up a whole morning of people signing in.
    customRules: { "/sign-in/email": { window: 20, max: 20 } },
  },
  // status and level are deliberately not exposed to sign-up: they come from column defaults,
  // and only server/domain/people.ts changes them.
  emailAndPassword: {
    enabled: true,
    minPasswordLength: 8,
    requireEmailVerification: true,
    revokeSessionsOnPasswordReset: true,
    sendResetPassword: ({ user, url }) =>
      sendLetter({
        to: user.email,
        subject: "تغيير كلمة المرور",
        heading: "تغيير كلمة المرور",
        body: "دوس على الزرار واختار كلمة مرور جديدة. اللينك شغال لمدة ساعة.",
        button: "اختار كلمة مرور جديدة",
        url,
        footer: "لو مش إنت اللي طلبت ده، سيب الرسالة وكلمة مرورك هتفضل زي ما هي.",
      }),
  },
  emailVerification: {
    sendOnSignUp: true,
    sendOnSignIn: true,
    autoSignInAfterVerification: true,
    sendVerificationEmail: ({ user, url }) =>
      sendLetter({
        to: user.email,
        subject: "أكّد بريدك الإلكتروني",
        heading: `أهلًا ${user.name}`,
        body: "فاضل خطوة: أكّد إن البريد ده بتاعك عشان طلب انضمامك يوصل للمدير.",
        button: "أكّد البريد",
        url,
        footer: "لو مش إنت اللي عملت الحساب ده، ما تدوسش على الزرار وتجاهل الرسالة.",
      }),
    afterEmailVerification: (user) => acceptInvitation(user.id),
  },
  databaseHooks: {
    session: {
      create: {
        before: async (session) => {
          const [user] = await db.select({ status: users.status }).from(users).where(eq(users.id, session.userId));
          if (user?.status === "disabled") {
            throw new APIError("FORBIDDEN", { code: "ACCOUNT_DISABLED", message: "Account disabled" });
          }
        },
      },
    },
  },
  plugins: [haveIBeenPwned(), nextCookies()],
});
