"use client";
import { Copy, Download } from "lucide-react";
import { type FormEvent, type ReactNode, useState } from "react";
import { APP_DIGITS, readCode, showCode } from "@/lib/two-factor";
import { useToast } from "@/ui/overlays";
import { Button, Field, Input } from "@/ui/primitives";
import { authClient, authMessage } from "./client";
import { FormError, PasswordInput } from "./login";
import styles from "./two-factor.module.css";

const OFFLINE = "مفيش اتصال بالسيرفر. اتأكد من النت وجرّب تاني.";
type Answer<T> = { data: T | null; error: { code?: string; status?: number } | null };

/** Asks Better Auth for something and keeps what went wrong next to the form */
export function useAsk() {
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const ask = async <T,>(call: () => Promise<Answer<T>>, then: (data: T) => void | Promise<void>) => {
    setBusy(true);
    setError("");
    try {
      const { data, error } = await call();
      if (error || !data) setError(authMessage(error ?? {}));
      else await then(data);
    } catch {
      setError(OFFLINE);
    } finally {
      setBusy(false);
    }
  };
  return { ask, error, setError, busy };
}

/** One field for a code of the app or a backup code */
export const CodeInput = ({ label }: { label: string }) => (
  <Field label={label}>
    <Input
      name="code"
      dir="ltr"
      inputMode="numeric"
      autoComplete="one-time-code"
      className={styles.code}
      required
      autoFocus
    />
  </Field>
);

type PasswordProps = {
  children?: ReactNode;
  submit: string;
  busy: boolean;
  error: string;
  onSubmit: (password: string) => void;
};
/** Nobody changes how somebody else signs in just because they left their screen open. */
export const PasswordStep = ({ children, submit, busy, error, onSubmit }: PasswordProps) => (
  <form
    className="stack"
    onSubmit={(e) => {
      e.preventDefault();
      onSubmit(String(new FormData(e.currentTarget).get("password")));
    }}
  >
    {children}
    <Field label="كلمة مرورك">
      <PasswordInput label="كلمة مرورك" />
    </Field>
    <FormError>{error}</FormError>
    <Button type="submit" primary wide disabled={busy}>
      {submit}
    </Button>
  </form>
);

type Made = { uri: string; secret: string; codes: string[]; picture: { path: string; size: number } };
/** Password, then the app, then the backup codes. It is on only after the app gave a right code. */
export function TwoFactorSetup({ onDone }: { onDone: () => void }) {
  const { ask, error, setError, busy } = useAsk();
  const [made, setMade] = useState<Made | null>(null);
  const [on, setOn] = useState(false);

  if (made && on) return <BackupCodes codes={made.codes} title="الدخول بخطوتين اشتغل" onDone={onDone} />;
  if (!made) {
    return (
      <PasswordStep
        submit="كمّل"
        busy={busy}
        error={error}
        onSubmit={(password) =>
          ask(
            () => authClient.twoFactor.enable({ password }),
            async (data) => {
              if (!("totpURI" in data)) return;
              setMade({
                uri: data.totpURI,
                secret: new URL(data.totpURI).searchParams.get("secret") ?? "",
                codes: data.backupCodes,
                picture: await draw(data.totpURI),
              });
            },
          )
        }
      >
        <p>
          نزّل على موبايلك تطبيق أكواد مجاني: <bdi>Google Authenticator</bdi> أو <bdi>Microsoft Authenticator</bdi>. ولو
          عندك واحد منهم كمّل على طول.
        </p>
      </PasswordStep>
    );
  }
  const confirm = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const typed = readCode(String(new FormData(e.currentTarget).get("code")));
    if (typed?.kind !== "app") return setError(`الكود ${APP_DIGITS} أرقام.`);
    ask(
      () => authClient.twoFactor.verifyTotp({ code: typed.code }),
      () => setOn(true),
    );
  };
  return (
    <form className="stack" onSubmit={confirm}>
      <p>في التطبيق دوس على علامة + وصوّر المربع ده.</p>
      <svg
        className={styles.picture}
        viewBox={`0 0 ${made.picture.size} ${made.picture.size}`}
        role="img"
        aria-label="كود التصوير للتطبيق"
      >
        <path d={made.picture.path} />
      </svg>
      <a className={`btn ${styles.phone}`} href={made.uri}>
        إنت على الموبايل؟ افتحه في التطبيق
      </a>
      <details className={styles.byHand}>
        <summary>مش قادر تصوّره؟</summary>
        <p>اختار في التطبيق إنك تكتب المفتاح بإيدك، واكتب ده:</p>
        <code dir="ltr">{made.secret.match(/.{1,4}/g)?.join(" ")}</code>
      </details>
      <CodeInput label="الكود اللي ظهر في التطبيق" />
      <FormError>{error}</FormError>
      <Button type="submit" primary wide disabled={busy}>
        شغّل الدخول بخطوتين
      </Button>
    </form>
  );
}

/** Drawn here: the picture holds the secret, so no other service may see it. */
async function draw(text: string) {
  // Few people ever open this, so its code is loaded only then.
  const { encode } = await import("uqr");
  const { data, size } = encode(text, { border: 3, ecc: "M" });
  const path = data.flatMap((row, y) => row.map((dark, x) => (dark ? `M${x} ${y}h1v1h-1z` : ""))).join("");
  return { path, size };
}

type CodesProps = { codes: string[]; title: string; onDone: () => void };
export function BackupCodes({ codes, title, onDone }: CodesProps) {
  const toast = useToast();
  const lines = codes.map(showCode);
  const copy = () =>
    navigator.clipboard.writeText(lines.join("\n")).then(
      () => toast("الأكواد اتنسخت"),
      () => toast("ما اتنسختش. انقلها بإيدك.", { bad: true }),
    );
  const download = () => {
    const url = URL.createObjectURL(new Blob([`أكواد احتياطية لسيستم عبدالله بخيت\n\n${lines.join("\n")}\n`]));
    Object.assign(document.createElement("a"), { href: url, download: "أكواد-احتياطية.txt" }).click();
    setTimeout(() => URL.revokeObjectURL(url), 1_000);
  };
  return (
    <div className="stack">
      <h2>{title}</h2>
      <p>
        دي أكواد احتياطية. لو موبايلك ضاع أو مش معاك، كل كود منهم بيدخّلك مرة واحدة. احفظها في مكان غير الموبايل، لأنها
        مش هتظهر تاني.
      </p>
      <ul className={`num ${styles.codes}`} dir="ltr" aria-label="الأكواد الاحتياطية">
        {lines.map((line) => (
          <li key={line}>{line}</li>
        ))}
      </ul>
      <div className="g2">
        <Button icon={Copy} onClick={copy}>
          انسخها
        </Button>
        <Button icon={Download} onClick={download}>
          نزّلها
        </Button>
      </div>
      <Button primary wide onClick={onDone}>
        حفظتها
      </Button>
    </div>
  );
}
