"use client";
import { useRouter } from "next/navigation";
import { type FormEvent, useState } from "react";
import { Button, Field } from "@/ui/primitives";
import { AuthCard } from "./auth-card";
import { authClient, authMessage } from "./client";
import { FormError, PasswordInput } from "./login";

export function ResetPassword({ token }: { token: string | undefined }) {
  const router = useRouter();
  const [error, setError] = useState(token ? "" : "اللينك ده انتهى. اطلب واحد جديد من شاشة الدخول.");
  const [busy, setBusy] = useState(false);
  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setBusy(true);
    setError("");
    const newPassword = String(new FormData(e.currentTarget).get("password"));
    try {
      const { error } = await authClient.resetPassword({ newPassword, token });
      if (error) return setError(authMessage(error));
      router.replace("/login");
    } catch {
      setError("مفيش اتصال بالسيرفر. اتأكد من النت وجرّب تاني.");
    } finally {
      setBusy(false);
    }
  };
  return (
    <AuthCard>
      {() => (
        <form className="stack" style={{ gap: 14 }} onSubmit={submit}>
          <h1>كلمة مرور جديدة</h1>
          {token && (
            <Field label="كلمة المرور الجديدة">
              <PasswordInput isNew label="كلمة المرور الجديدة" />
            </Field>
          )}
          <FormError>{error}</FormError>
          {token ? (
            <Button type="submit" primary wide disabled={busy}>
              حفظ
            </Button>
          ) : (
            <Button wide onClick={() => router.replace("/login")}>
              شاشة الدخول
            </Button>
          )}
        </form>
      )}
    </AuthCard>
  );
}
