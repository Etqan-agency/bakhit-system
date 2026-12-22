"use client";
import { Hourglass, LogOut, RefreshCw } from "lucide-react";
import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { Button, Pit } from "@/ui/primitives";
import { AuthCard } from "./auth-card";
import { authClient } from "./client";

export function Pending({ name, approver }: { name: string; approver: string }) {
  const router = useRouter();
  const [checking, check] = useTransition();
  const signOut = async () => {
    await authClient.signOut();
    router.replace("/login");
  };
  return (
    <AuthCard>
      {() => (
        <>
          <div className="row">
            <Pit icon={Hourglass} />
            <h1>طلبك وصل يا {name.split(" ")[0]}</h1>
          </div>
          <p className="muted">بريدك اتأكد. فاضل {approver} يوافق على انضمامك، وبعدها تدخل على لوحتك على طول.</p>
          <Button primary wide icon={RefreshCw} disabled={checking} onClick={() => check(() => router.refresh())}>
            شوف الحالة
          </Button>
          <Button icon={LogOut} onClick={signOut}>
            خروج
          </Button>
        </>
      )}
    </AuthCard>
  );
}
