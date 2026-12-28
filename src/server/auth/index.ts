import { randomInt } from "node:crypto";
import { APIError, betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { createAuthMiddleware } from "better-auth/api";
import { nextCookies } from "better-auth/next-js";
import { haveIBeenPwned } from "better-auth/plugins/haveibeenpwned";
import { twoFactor } from "better-auth/plugins/two-factor";
import { eq } from "drizzle-orm";
import { BACKUP_DIGITS } from "@/lib/two-factor";
import { db } from "../db";
import { accounts, rateLimits, sessions, twoFactors, users, verifications } from "../db/schema";
import { acceptInvitation } from "../domain/people";
import { passwordReset, twoFactorTurned } from "../domain/security";
import { env } from "../env";
import { sendLetter } from "../mail";

export const auth = betterAuth({
  appName: "CRM عبدالله بخيت",
  baseURL: env.APP_URL,
  secret: env.AUTH_SECRET,
  database: drizzleAdapter(db, {
    provider: "pg",
    schema: {
      user: users,
      session: sessions,
      account: accounts,
      verification: verifications,
      rateLimit: rateLimits,
      twoFactor: twoFactors,
    },
  }),
  advanced: {
    database: { generateId: "uuid" },
    // The app always runs behind one reverse proxy (Caddy, see Caddyfile/compose.yml) that appends the
    // real client IP as the LAST X-Forwarded-For entry. Naming a trusted hop makes Better Auth read that
    // last entry and ignore anything a client prepended. Without this a forged X-Forwarded-For lets a
    // caller either slip the per-address sign-in limit (a single rotating value never repeats a bucket)
    // or, with two entries, collapse everyone into one shared bucket and lock all sign-ins out.
    // Only loopback is trusted: the test and e2e harnesses emulate outside clients from 10.x addresses
    // (tests/security.test.ts, e2e/helpers.ts), so that range must stay untrusted and keep its own bucket.
    ipAddress: { trustedProxies: ["127.0.0.1/32", "::1/128"] },
  },
  // Names and images are managed only through server/domain/people.ts (admin flows, each an audited event).
  // Better Auth still exposes POST /update-user, which would let any signed-in person rewrite their own
  // display name — with no length limit and no event — and so impersonate a manager in chat and notices.
  // The app never calls it, so close it. (change-email and delete-user are already disabled by default.)
  hooks: {
    before: createAuthMiddleware(async (ctx) => {
      if (ctx.path === "/update-user") {
        throw new APIError("NOT_FOUND", { code: "NOT_AVAILABLE", message: "مش متاح." });
      }
      // Anyone may send this, with any name: an empty one says nothing to the manager who approves, and a very long one
      // used to push the buttons of every applicant off the page. The same limits as when a manager edits it.
      if (ctx.path === "/sign-up/email") {
        const name = typeof ctx.body?.name === "string" ? ctx.body.name.trim() : "";
        if (name.length < 3 || name.length > 80) {
          throw new APIError("BAD_REQUEST", { code: "INVALID_NAME", message: "Name must have 3 to 80 characters" });
        }
      }
    }),
  },
  rateLimit: {
    storage: "database",
    // Limits are per IP and the whole office shares one. The default of 3 per 10 seconds would lock people out at 9 a.m.
    // The count only starts over after a quiet `window`, so a long one adds up a whole morning of people signing in.
    // Guessing codes is stopped per person by the two-factor plugin: 5 tries each time, 10 in a row lock it for a while.
    customRules: { "/sign-in/email": { window: 20, max: 20 }, "/two-factor/*": { window: 20, max: 20 } },
  },
  // status and level are deliberately not exposed to sign-up: they come from column defaults,
  // and only server/domain/people.ts changes them.
  emailAndPassword: {
    enabled: true,
    minPasswordLength: 8,
    requireEmailVerification: true,
    revokeSessionsOnPasswordReset: true,
    onPasswordReset: async ({ user }) => {
      await passwordReset(user.id);
    },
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
    user: {
      update: {
        // These two change the person only when they turn it on or off.
        after: async (user, ctx) => {
          if (ctx?.path === "/two-factor/verify-totp") await twoFactorTurned(user.id, true);
          if (ctx?.path === "/two-factor/disable") await twoFactorTurned(user.id, false);
        },
      },
    },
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
  plugins: [
    haveIBeenPwned(),
    twoFactor({
      // What the authenticator app shows. Not every one of them writes Arabic well.
      issuer: "Abdallah Bakhit CRM",
      backupCodeOptions: {
        // Digits, so they are typed in the same field as the app's, from any keyboard.
        customBackupCodesGenerate: () =>
          Array.from({ length: 10 }, () => String(randomInt(10 ** BACKUP_DIGITS)).padStart(BACKUP_DIGITS, "0")),
      },
    }),
    nextCookies(),
  ],
});
