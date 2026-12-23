"use client";
import { LogOut, ShieldCheck } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button, Pit } from "@/ui/primitives";
import { AuthCard } from "./auth-card";
import { authClient } from "./client";
import { enter } from "./enter";
import { TwoFactorSetup } from "./two-factor";

export function Secure({ name }: { name: string }) {
  const router = useRouter();
  const [leaving, setLeaving] = useState(false);
  const signOut = async () => {
    setLeaving(true);
    await authClient.signOut();
    router.replace("/login");
  };
  return (
    <AuthCard>
      {(leave) => (
        <>
          <div className="row">
            <Pit icon={ShieldCheck} />
            <h1>خطوة واحدة يا {name.split(" ")[0]}</h1>
          </div>
          <p className="muted">الإدارة طلبت الدخول بخطوتين لحسابك: كود من موبايلك بعد كلمة المرور. بتتعمل مرة واحدة.</p>
          <TwoFactorSetup onDone={() => enter(router, leave)} />
          <Button icon={LogOut} onClick={signOut} disabled={leaving}>
            خروج
          </Button>
        </>
      )}
    </AuthCard>
  );
}
