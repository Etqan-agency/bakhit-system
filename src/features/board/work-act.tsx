"use client";
import { ArrowLeft, Check, FileText, Hand, type LucideIcon, Phone, Play, Share2, UserCheck } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { remind } from "@/features/collections/actions";
import { UpdateForm } from "@/features/customers/update-form";
import { finish, solve, start } from "@/features/operations/actions";
import type { Work, WorkKind } from "@/lib/work";
import { Dialog } from "@/ui/overlays";
import { Button } from "@/ui/primitives";
import { useRun } from "@/ui/use-run";
import { ShareDialog } from "./share-dialog";

const GO: Partial<Record<WorkKind, { label: string; icon: LucideIcon }>> = {
  waiting: { label: "استلم", icon: Hand },
  applicants: { label: "راجعهم", icon: UserCheck },
  renewal: { label: "افتح الاشتراك", icon: Phone },
  onboarding: { label: "افتح التجهيز", icon: ArrowLeft },
  report: { label: "افتح التقرير", icon: FileText },
};

/** The one step that moves this thing on, wherever it is shown. */
export function WorkAct({ work, primary }: { work: Work; primary?: boolean }) {
  const { run, busy, toast } = useRun();
  const [open, setOpen] = useState(false);
  const { customer, id } = work;
  const go = GO[work.kind];
  if (go) {
    return (
      <Link className={primary ? "btn primary" : "btn"} href={work.href}>
        <go.icon size={15} />
        {go.label}
      </Link>
    );
  }
  if (work.kind === "unowned" && work.slot) {
    return (
      <>
        <Button icon={Share2} primary={primary} onClick={() => setOpen(true)}>
          وزّعهم
        </Button>
        <ShareDialog open={open} close={() => setOpen(false)} pile={{ slot: work.slot }} />
      </>
    );
  }
  if (!customer) return null;
  const item = { customerId: customer.id, id };
  if (work.kind === "task") {
    return (
      <Button
        icon={Check}
        primary={primary}
        disabled={busy}
        onClick={() =>
          run(
            () => finish({ ...item, done: true }),
            () => toast(`خلصت: ${work.title}`),
          )
        }
      >
        تم
      </Button>
    );
  }
  if (work.kind === "issue") {
    return work.status === "open" ? (
      <Button icon={Play} primary={primary} disabled={busy} onClick={() => run(() => start(item))}>
        ابدأ فيها
      </Button>
    ) : (
      <Button
        icon={Check}
        primary={primary}
        disabled={busy}
        onClick={() =>
          run(
            () => solve(item),
            () => toast(`اتحلت: ${work.title}`),
          )
        }
      >
        اتحلت
      </Button>
    );
  }
  if (work.kind === "payment") {
    return (
      <Button
        icon={Check}
        primary={primary}
        disabled={busy}
        onClick={() =>
          run(
            () => remind(item),
            () => toast("اتسجّل إنك فكّرته"),
          )
        }
      >
        تم التذكير
      </Button>
    );
  }
  return (
    <>
      <Button icon={Phone} primary={primary} onClick={() => setOpen(true)}>
        سجّل تواصل
      </Button>
      <Dialog open={open} onOpenChange={setOpen} icon={Phone} width={460} title="سجّل تواصل" note={customer.name}>
        <div className="body" style={{ paddingBottom: 16 }}>
          <UpdateForm customerId={customer.id} onSaved={() => setOpen(false)} />
        </div>
      </Dialog>
    </>
  );
}
