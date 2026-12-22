"use client";
import { Mail, RotateCw, Send, X } from "lucide-react";
import { type FormEvent, useState } from "react";
import { formatDay } from "@/lib/dates";
import { FUNCTION, type JobFunction } from "@/lib/labels";
import type { InvitationRow } from "@/server/domain/people";
import { Dialog } from "@/ui/overlays";
import { ActionsHead, Button, Chip, EmptyState, Field, IconButton, Input, Select, type Tone } from "@/ui/primitives";
import { useRun } from "@/ui/use-run";
import { invite, resend, revoke } from "./actions";
import { FunctionChecks } from "./functions";
import styles from "./people.module.css";

const STATUS: Record<InvitationRow["status"], { label: string; tone?: Tone }> = {
  pending: { label: "مستني يقبل", tone: "info" },
  accepted: { label: "انضم", tone: "good" },
  expired: { label: "وقتها خلص", tone: "warn" },
  revoked: { label: "اتلغت" },
};

export function InviteButton({ departments }: { departments: { id: string; name: string }[] }) {
  const { run, busy, toast } = useRun();
  const [open, setOpen] = useState(false);
  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const data = new FormData(e.currentTarget);
    const input = {
      name: String(data.get("name")),
      email: String(data.get("email")),
      departmentId: String(data.get("department")),
      functions: data.getAll("functions") as JobFunction[],
    };
    run(
      () => invite(input),
      ({ sent }) => {
        setOpen(false);
        if (sent) toast(`الدعوة وصلت بريد ${input.name}`);
        else toast("الدعوة اتسجّلت، بس الرسالة ما اتبعتتش. ابعتها تاني من القايمة.", { bad: true });
      },
    );
  };
  return (
    <>
      <Button primary icon={Send} onClick={() => setOpen(true)}>
        دعوة موظف
      </Button>
      <Dialog
        open={open}
        onOpenChange={setOpen}
        icon={Mail}
        title="دعوة موظف جديد"
        note="هيوصله بريد فيه لينك، وأول ما يأكد بريده يدخل على طول"
        footer={
          <>
            <Button onClick={() => setOpen(false)}>إلغاء</Button>
            <span className="gap" />
            <Button type="submit" form="invite" primary icon={Send} disabled={busy}>
              ابعت الدعوة
            </Button>
          </>
        }
      >
        <form id="invite" className="body" onSubmit={submit}>
          <Field label="الاسم بالكامل">
            <Input name="name" required minLength={3} maxLength={80} />
          </Field>
          <Field label="البريد الإلكتروني">
            <Input name="email" type="email" dir="ltr" required />
          </Field>
          <Field label="القسم">
            <Select name="department" label="القسم" options={departments.map((d) => [d.id, d.name] as const)} />
          </Field>
          <FunctionChecks />
        </form>
      </Dialog>
    </>
  );
}

export function Invitations({ rows, manages }: { rows: InvitationRow[]; manages: boolean }) {
  const { run, busy, toast } = useRun();
  if (!rows.length) {
    return (
      <EmptyState icon={Mail} title="مفيش دعوات لسه">
        ابعت دعوة بالبريد، وصاحبها يدخل من غير ما يستنى موافقة.
      </EmptyState>
    );
  }
  return (
    <table className="table">
      <thead>
        <tr>
          <th>المدعو</th>
          <th className="md">القسم</th>
          <th className="md">اتبعتت</th>
          <th>الحالة</th>
          <ActionsHead />
        </tr>
      </thead>
      <tbody>
        {rows.map((r) => (
          <tr key={r.id}>
            <td>
              <span className="duo">
                <strong>{r.name}</strong>
                <small>
                  <bdi className={styles.email}>{r.email}</bdi>
                </small>
              </span>
            </td>
            <td className="md">
              <span className="duo">
                {r.department}
                <small>{r.functions.map((f) => FUNCTION[f]).join("، ")}</small>
              </span>
            </td>
            <td className="md">
              <span className="duo">
                {formatDay(r.createdAt)}
                <small>{r.by}</small>
              </span>
            </td>
            <td>
              <span className="duo">
                <Chip tone={STATUS[r.status].tone}>{STATUS[r.status].label}</Chip>
                {r.status === "pending" && <small>لحد {formatDay(r.expiresAt)}</small>}
                {r.acceptedAt && <small>{formatDay(r.acceptedAt)}</small>}
              </span>
            </td>
            <td>
              {manages && (r.status === "pending" || r.status === "expired") && (
                <span className="row">
                  <IconButton
                    icon={RotateCw}
                    label={`ابعت دعوة ${r.name} تاني`}
                    disabled={busy}
                    onClick={() =>
                      run(
                        () => resend(r.id),
                        ({ sent }) =>
                          sent
                            ? toast("اتبعتت تاني، ومدتها بدأت من جديد")
                            : toast("الرسالة ما اتبعتتش. جرّب بعد شوية.", { bad: true }),
                      )
                    }
                  />
                  {r.status === "pending" && (
                    <IconButton
                      icon={X}
                      label={`إلغاء دعوة ${r.name}`}
                      disabled={busy}
                      onClick={() =>
                        run(
                          () => revoke(r.id),
                          () => toast("الدعوة اتلغت"),
                        )
                      }
                    />
                  )}
                </span>
              )}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
