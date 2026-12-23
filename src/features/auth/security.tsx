"use client";
import { KeyRound, MonitorSmartphone, ShieldCheck, ShieldOff } from "lucide-react";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { codes as countCodes, devices } from "@/lib/plural";
import { Dialog } from "@/ui/overlays";
import { Button, Chip, Skeleton } from "@/ui/primitives";
import { useRun } from "@/ui/use-run";
import { security, signOutElsewhere } from "./actions";
import { authClient } from "./client";
import { BackupCodes, PasswordStep, TwoFactorSetup, useAsk } from "./two-factor";

type Step = "home" | "setup" | "renew" | "off" | { codes: string[] };
type Found = { on: boolean; codes: number; others: number; required: boolean };

const TITLE = { home: "الأمان", setup: "شغّل الدخول بخطوتين", renew: "أكواد احتياطية جديدة", off: "وقّف الدخول بخطوتين" };

/** How this person signs in, and where they are signed in */
export function SecurityDialog({ open, close }: { open: boolean; close: () => void }) {
  const [step, setStep] = useState<Step>("home");
  // Whatever was half done starts over the next time.
  useEffect(() => {
    if (open) setStep("home");
  }, [open]);
  return (
    <Dialog
      open={open}
      onOpenChange={close}
      icon={ShieldCheck}
      width={460}
      title={typeof step === "string" ? TITLE[step] : TITLE.renew}
    >
      <div className="body">
        <Steps step={step} go={setStep} />
      </div>
    </Dialog>
  );
}

function Steps({ step, go }: { step: Step; go: (step: Step) => void }) {
  const router = useRouter();
  const { ask, error, busy } = useAsk();
  const { toast } = useRun();
  const home = () => {
    go("home");
    router.refresh();
  };
  if (typeof step === "object") {
    return <BackupCodes codes={step.codes} title="القديمة بقت مش شغالة" onDone={home} />;
  }
  if (step === "setup") return <TwoFactorSetup onDone={home} />;
  if (step === "renew") {
    return (
      <PasswordStep
        submit="اعمل أكواد جديدة"
        busy={busy}
        error={error}
        onSubmit={(password) =>
          ask(
            () => authClient.twoFactor.generateBackupCodes({ password }),
            ({ backupCodes }) => go({ codes: backupCodes }),
          )
        }
      >
        <p>الأكواد القديمة هتقف، حتى اللي ما استخدمتهاش.</p>
      </PasswordStep>
    );
  }
  if (step === "off") {
    return (
      <PasswordStep
        submit="وقّفه"
        busy={busy}
        error={error}
        onSubmit={(password) =>
          ask(
            () => authClient.twoFactor.disable({ password }),
            () => {
              toast("الدخول بقى بكلمة المرور بس");
              home();
            },
          )
        }
      >
        <p>هتدخل بكلمة المرور لوحدها. لو غيّرت موبايلك، وقّفه هنا وشغّله تاني من الموبايل الجديد.</p>
      </PasswordStep>
    );
  }
  return <Home go={go} />;
}

function Home({ go }: { go: (step: Step) => void }) {
  const { run, busy, toast } = useRun();
  const [found, setFound] = useState<Found | null>(null);
  const load = useCallback(() => run(() => security(null), setFound), [run]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: once, when it opens
  useEffect(load, []);
  if (!found) return [1, 2].map((i) => <Skeleton key={i} height={62} />);
  return (
    <>
      <div className="setting">
        <span className="duo">
          <strong>الدخول بخطوتين {found.on && <Chip tone="good">شغال</Chip>}</strong>
          <small>
            {found.on
              ? found.codes
                ? `فاضل ${countCodes(found.codes)}`
                : "الأكواد الاحتياطية خلصت. اعمل غيرها."
              : "كود من موبايلك بعد كلمة المرور. فاللي يعرف كلمة مرورك لوحدها ما يقدرش يدخل."}
            {found.on && found.required && " · الإدارة طالباه من الكل في مستواك"}
          </small>
        </span>
        {!found.on && (
          <Button primary icon={ShieldCheck} onClick={() => go("setup")}>
            شغّله
          </Button>
        )}
      </div>
      {found.on && (
        <div className="g2">
          <Button icon={KeyRound} onClick={() => go("renew")}>
            أكواد جديدة
          </Button>
          <Button icon={ShieldOff} onClick={() => go("off")}>
            {found.required ? "غيّر الموبايل" : "وقّفه"}
          </Button>
        </div>
      )}
      <div className="setting">
        <span className="duo">
          <strong>الأجهزة التانية</strong>
          <small>
            {found.others ? `حسابك مفتوح على ${devices(found.others)} غير ده` : "حسابك مفتوح على الجهاز ده بس"}
          </small>
        </span>
        {found.others > 0 && (
          <Button
            icon={MonitorSmartphone}
            disabled={busy}
            onClick={() =>
              run(
                () => signOutElsewhere(null),
                () => {
                  toast("اتقفل على الأجهزة التانية");
                  load();
                },
              )
            }
          >
            اقفله عليها
          </Button>
        )}
      </div>
    </>
  );
}
