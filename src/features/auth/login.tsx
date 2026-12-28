"use client";
import { MailCheck, ShieldCheck } from "lucide-react";
import { useRouter } from "next/navigation";
import { type FormEvent, type ReactNode, useState } from "react";
import { readCode } from "@/lib/two-factor";
import { Keys, Switch } from "@/ui/interactive";
import { Button, Field, Input, Pit } from "@/ui/primitives";
import { AuthCard } from "./auth-card";
import { authClient, authMessage, mustStartOver } from "./client";
import { enter } from "./enter";
import { CodeInput } from "./two-factor";

type View = "login" | "join" | "forgot" | "sent" | "code";

export function PasswordInput({ isNew, label = "كلمة المرور" }: { isNew?: boolean; label?: string }) {
  const [visible, setVisible] = useState(false);
  return (
    <Input
      name="password"
      aria-label={label}
      type={visible ? "text" : "password"}
      dir="ltr"
      required
      minLength={isNew ? 8 : undefined}
      autoComplete={isNew ? "new-password" : "current-password"}
      after={
        <button type="button" className="link" onClick={() => setVisible(!visible)}>
          {visible ? "إخفاء" : "إظهار"}
        </button>
      }
    />
  );
}

export const FormError = ({ children }: { children: ReactNode }) =>
  children ? (
    <p className="form-error" role="alert">
      {children}
    </p>
  ) : null;

type Props = {
  returning?: number;
  notice?: string /** came from the link in an invitation */;
  invited?: { name: string; email: string };
};
export function Login({ returning, notice, invited }: Props) {
  const router = useRouter();
  const [view, setView] = useState<View>(invited ? "join" : "login");
  const [error, setError] = useState(notice ?? "");
  const [busy, setBusy] = useState(false);
  const [remember, setRemember] = useState(true);
  const [sentTo, setSentTo] = useState("");

  const [trust, setTrust] = useState(false);

  const show = (next: View) => {
    setError("");
    setView(next);
  };

  /** The second step, for whoever turned it on */
  const confirm = async (e: FormEvent<HTMLFormElement>, leave: (sections: number) => Promise<void>) => {
    e.preventDefault();
    const typed = readCode(String(new FormData(e.currentTarget).get("code")));
    if (!typed) return setError("اكتب الـ 6 أرقام اللي في التطبيق، أو كود احتياطي من 8 أرقام.");
    setBusy(true);
    setError("");
    try {
      const input = { code: typed.code, trustDevice: trust };
      const { error } =
        typed.kind === "app"
          ? await authClient.twoFactor.verifyTotp(input)
          : await authClient.twoFactor.verifyBackupCode(input);
      if (error) {
        if (mustStartOver(error)) setView("login");
        return setError(authMessage(error));
      }
      await enter(router, leave);
    } catch {
      setError("مفيش اتصال بالسيرفر. اتأكد من النت وجرّب تاني.");
    } finally {
      setBusy(false);
    }
  };

  const submit = async (e: FormEvent<HTMLFormElement>, leave: (sections: number) => Promise<void>) => {
    e.preventDefault();
    const data = new FormData(e.currentTarget);
    const email = String(data.get("email")).trim();
    const password = String(data.get("password"));
    setBusy(true);
    setError("");
    try {
      const { data: answer, error } =
        view === "login"
          ? await authClient.signIn.email({ email, password, rememberMe: remember, callbackURL: "/login" })
          : view === "join"
            ? await authClient.signUp.email({
                email,
                password,
                name: String(data.get("name")).trim(),
                callbackURL: "/login",
              })
            : await authClient.requestPasswordReset({ email, redirectTo: "/reset-password" });
      if (error) return setError(authMessage(error));
      if (view !== "login") {
        setSentTo(email);
        return setView("sent");
      }
      if (answer && "twoFactorRedirect" in answer) return setView("code");
      await enter(router, leave);
    } catch {
      setError("مفيش اتصال بالسيرفر. اتأكد من النت وجرّب تاني.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <AuthCard returning={returning}>
      {(leave) => {
        if (view === "sent") {
          return (
            <>
              <div className="row">
                <Pit icon={MailCheck} />
                <h1>شوف بريدك</h1>
              </div>
              <p className="muted">
                لو <b dir="ltr">{sentTo}</b> صحيح، هتلاقي رسالة فيها لينك. افتحها وكمّل من هناك.
              </p>
              <Button wide onClick={() => show("login")}>
                رجوع لتسجيل الدخول
              </Button>
            </>
          );
        }
        if (view === "code") {
          return (
            <form key={view} className="stack" style={{ gap: 14 }} onSubmit={(e) => confirm(e, leave)}>
              <div className="row">
                <Pit icon={ShieldCheck} />
                <h1>الخطوة التانية</h1>
              </div>
              <p className="muted">
                افتح تطبيق الأكواد على موبايلك واكتب الكود. ولو موبايلك مش معاك، اكتب كود احتياطي.
              </p>
              <CodeInput label="الكود" />
              <span className="row muted">
                <Switch checked={trust} onChange={setTrust} label="ما تسألنيش على الجهاز ده 30 يوم" />
                ما تسألنيش على الجهاز ده 30 يوم
              </span>
              <FormError>{error}</FormError>
              <Button type="submit" primary wide disabled={busy}>
                دخول
              </Button>
              <Button onClick={() => show("login")}>رجوع</Button>
              <small>ضاع الموبايل والأكواد؟ مديرك يقدر يصفّرها من «الموظفين».</small>
            </form>
          );
        }
        return (
          <form key={view} className="stack" style={{ gap: 14 }} onSubmit={(e) => submit(e, leave)}>
            {view === "forgot" ? (
              <h1>نسيت كلمة المرور؟</h1>
            ) : (
              <>
                <Keys
                  label="الدخول أو الانضمام"
                  value={view}
                  onChange={show}
                  options={[
                    ["login", "تسجيل الدخول"],
                    ["join", "حساب موظف جديد"],
                  ]}
                />
                <h1>{view === "login" ? "أهلًا بيك تاني" : "انضم للفريق"}</h1>
              </>
            )}
            {view === "join" && (
              <Field label="الاسم بالكامل">
                <Input
                  name="name"
                  defaultValue={invited?.name}
                  required
                  minLength={3}
                  maxLength={80}
                  autoComplete="name"
                />
              </Field>
            )}
            <Field label="البريد الإلكتروني">
              <Input
                name="email"
                type="email"
                dir="ltr"
                defaultValue={invited?.email}
                required
                autoComplete="username"
              />
            </Field>
            {view !== "forgot" && (
              <Field label="كلمة المرور">
                <PasswordInput isNew={view === "join"} />
              </Field>
            )}
            {view === "join" && (
              <small>
                8 حروف على الأقل.{" "}
                {invited
                  ? "بعد ما تأكد بريدك هتدخل على طول، طول ما الدعوة لسه شغالة."
                  : "بعد ما تأكد بريدك، المدير بيوافق على انضمامك."}
              </small>
            )}
            {view === "login" && (
              <div className="between">
                <span className="row muted">
                  <Switch checked={remember} onChange={setRemember} label="افتكرني" />
                  افتكرني
                </span>
                <button type="button" className="link" onClick={() => show("forgot")}>
                  نسيت كلمة المرور؟
                </button>
              </div>
            )}
            <FormError>{error}</FormError>
            <Button type="submit" primary wide disabled={busy}>
              {view === "login" ? "دخول" : view === "join" ? "إنشاء الحساب" : "ابعتلي لينك"}
            </Button>
            {view === "forgot" && <Button onClick={() => show("login")}>رجوع</Button>}
          </form>
        );
      }}
    </AuthCard>
  );
}
