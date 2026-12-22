"use client";
import { Check, UserPlus, X } from "lucide-react";
import { type FormEvent, useState, useTransition } from "react";
import { timeAgo } from "@/lib/dates";
import { FUNCTION, type JobFunction } from "@/lib/labels";
import { type Actor, can } from "@/lib/policy";
import { Block } from "@/ui/interactive";
import { Dialog, useToast } from "@/ui/overlays";
import { Avatar, Button, Chip, Field, Select } from "@/ui/primitives";
import { approve, reject } from "./actions";

export type Applicant = {
  id: string;
  name: string;
  email: string;
  emailVerified: boolean;
  isCompanyEmail: boolean;
  createdAt: Date;
};
type Props = { actor: Actor; applicants: Applicant[]; departments: { id: string; name: string }[] };

export function Applicants({ actor, applicants, departments }: Props) {
  const toast = useToast();
  const [busy, start] = useTransition();
  const [open, setOpen] = useState<{ kind: "approve" | "reject"; person: Applicant } | null>(null);
  if (!applicants.length) return null;

  const finish = (result: Awaited<ReturnType<typeof approve>>, done: string) => {
    if (!result.ok) return toast(result.error, { bad: true });
    setOpen(null);
    toast(done);
  };
  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const data = new FormData(e.currentTarget);
    if (!open) return;
    start(async () =>
      finish(
        await approve({
          userId: open.person.id,
          departmentId: String(data.get("department")),
          functions: data.getAll("functions") as JobFunction[],
        }),
        `${open.person.name} بقى من الفريق`,
      ),
    );
  };

  // A department manager can only bring people into their own department.
  const choices = actor.level === "gm" ? departments : departments.filter((d) => d.id === actor.departmentId);
  return (
    <Block className="card pad stack">
      <h2>طلبات الانضمام</h2>
      {applicants.map((p) => (
        <div key={p.id} className="stat-row wrap">
          <Avatar name={p.name} />
          <span className="duo">
            <strong>{p.name}</strong>
            <small>
              <bdi>{p.email}</bdi> · {timeAgo(p.createdAt)}
            </small>
          </span>
          {!p.emailVerified && <Chip tone="warn">لسه ما أكدش بريده</Chip>}
          {can(actor, "user.approve", p) ? (
            <>
              <Button icon={X} onClick={() => setOpen({ kind: "reject", person: p })}>
                رفض
              </Button>
              <Button primary icon={Check} onClick={() => setOpen({ kind: "approve", person: p })}>
                موافقة
              </Button>
            </>
          ) : (
            p.emailVerified && <Chip tone="info">محتاج موافقة المدير العام</Chip>
          )}
        </div>
      ))}
      <Dialog
        open={open?.kind === "approve"}
        onOpenChange={() => setOpen(null)}
        icon={UserPlus}
        title={`ضم ${open?.person.name ?? ""} للفريق`}
        note={open?.person.email}
        footer={
          <>
            <Button onClick={() => setOpen(null)}>إلغاء</Button>
            <span className="gap" />
            <Button type="submit" form="approve" primary icon={Check} disabled={busy}>
              موافقة
            </Button>
          </>
        }
      >
        <form id="approve" className="body" onSubmit={submit}>
          <Field label="القسم">
            <Select name="department" label="القسم" options={choices.map((d) => [d.id, d.name] as const)} />
          </Field>
          <fieldset className="fieldset">
            <legend>الوظائف (ممكن أكتر من واحدة)</legend>
            <div className="checks">
              {Object.entries(FUNCTION).map(([key, label]) => (
                <label key={key}>
                  <input type="checkbox" name="functions" value={key} />
                  {label}
                </label>
              ))}
            </div>
          </fieldset>
          <small>هيدخل بصلاحية «موظف»: يشوف شغله هو بس.</small>
        </form>
      </Dialog>
      <Dialog
        open={open?.kind === "reject"}
        onOpenChange={() => setOpen(null)}
        icon={X}
        width={480}
        title={`رفض طلب ${open?.person.name ?? ""}`}
        footer={
          <>
            <Button onClick={() => setOpen(null)}>إلغاء</Button>
            <span className="gap" />
            <Button
              primary
              disabled={busy}
              onClick={() => open && start(async () => finish(await reject({ userId: open.person.id }), "الطلب اترفض"))}
            >
              ارفض الطلب
            </Button>
          </>
        }
      >
        <p className="body">الحساب هيتقفل ومش هيقدر يدخل السيستم.</p>
      </Dialog>
    </Block>
  );
}
