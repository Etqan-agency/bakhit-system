"use client";
import { Pencil, Share2, ShieldCheck, ShieldOff, UserCheck, UserX } from "lucide-react";
import { type FormEvent, useState } from "react";
import { ShareDialog } from "@/features/board/share-dialog";
import { FUNCTION, type JobFunction, LEVEL, type Level } from "@/lib/labels";
import type { Member } from "@/server/domain/people";
import { Menu } from "@/ui/menu";
import { Dialog } from "@/ui/overlays";
import { ActionsHead, Avatar, Button, Chip, Field, Select } from "@/ui/primitives";
import { useRun } from "@/ui/use-run";
import { disable, enable, forgetPhone, update } from "./actions";
import { FunctionChecks } from "./functions";
import styles from "./people.module.css";

type Props = { members: Member[]; departments: { id: string; name: string }[] };
type Open = { kind: "edit" | "share" | "disable" | "phone"; person: Member };

export function Members({ members, departments }: Props) {
  const { run, busy, toast } = useRun();
  const [open, setOpen] = useState<Open | null>(null);
  const [level, setLevel] = useState<Level>("employee");
  const close = () => setOpen(null);
  const person = open?.person;
  const nameOf = (id: string | null) => departments.find((d) => d.id === id)?.name ?? "كل الأقسام";
  const finish = (done: string) => () => {
    close();
    toast(done);
  };
  const save = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!person) return;
    const data = new FormData(e.currentTarget);
    const input = {
      userId: person.id,
      level: person.may.promote ? level : person.level,
      departmentId: person.may.promote ? (data.get("department") as string | null) : person.departmentId,
      functions: data.getAll("functions") as JobFunction[],
    };
    run(() => update(input), finish(`اتحفظت بيانات ${person.name}`));
  };
  const actions = (m: Member) =>
    m.status === "disabled"
      ? [
          {
            label: "رجّع الحساب",
            icon: UserCheck,
            onSelect: () =>
              run(
                () => enable(m.id),
                () => toast(`${m.name} يقدر يدخل تاني`),
              ),
          },
        ]
      : [
          {
            label: "تعديل",
            icon: Pencil,
            onSelect: () => {
              setLevel(m.level);
              setOpen({ kind: "edit", person: m });
            },
          },
          { label: "وزّع شغله", icon: Share2, onSelect: () => setOpen({ kind: "share", person: m }) },
          ...(m.twoFactorEnabled
            ? [
                {
                  label: "صفّر الدخول بخطوتين",
                  icon: ShieldOff,
                  onSelect: () => setOpen({ kind: "phone" as const, person: m }),
                },
              ]
            : []),
          { label: "وقّف الحساب", icon: UserX, onSelect: () => setOpen({ kind: "disable", person: m }) },
        ];

  return (
    <>
      <table className="table">
        <thead>
          <tr>
            <th>الموظف</th>
            <th className="md">القسم</th>
            <th className="md">الوظائف</th>
            <th>الصلاحية</th>
            <ActionsHead />
          </tr>
        </thead>
        <tbody>
          {members.map((m) => (
            <tr key={m.id}>
              <td>
                <span className="row">
                  <Avatar name={m.name} />
                  <span className="duo">
                    <strong>
                      {m.name}
                      {m.twoFactorEnabled && (
                        <ShieldCheck className={styles.secured} size={14} role="img" aria-label="بيدخل بخطوتين" />
                      )}
                    </strong>
                    <small>
                      <bdi className={styles.email}>{m.email}</bdi>
                    </small>
                  </span>
                </span>
              </td>
              <td className="md">{nameOf(m.departmentId)}</td>
              <td className="md">{m.functions.map((f) => FUNCTION[f]).join("، ") || "—"}</td>
              <td>
                {m.status === "disabled" ? (
                  <Chip tone="bad">موقوف</Chip>
                ) : m.away ? (
                  <Chip tone="warn">في إجازة</Chip>
                ) : (
                  <Chip tone={m.level === "employee" ? undefined : "info"}>{LEVEL[m.level]}</Chip>
                )}
              </td>
              <td>{m.may.manage && <Menu label={`إجراءات ${m.name}`} items={actions(m)} />}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <Dialog
        open={open?.kind === "edit"}
        onOpenChange={close}
        icon={Pencil}
        title={`تعديل ${person?.name ?? ""}`}
        note={person?.email}
        footer={
          <>
            <Button onClick={close}>إلغاء</Button>
            <span className="gap" />
            <Button type="submit" form="member" primary disabled={busy}>
              حفظ
            </Button>
          </>
        }
      >
        <form id="member" className="body" onSubmit={save}>
          {person?.may.promote && (
            <>
              <Field label="الصلاحية">
                <Select
                  label="الصلاحية"
                  value={level}
                  onChange={(e) => setLevel(e.target.value as Level)}
                  options={Object.entries(LEVEL)}
                />
              </Field>
              {level !== "gm" && (
                <Field label="القسم">
                  <Select
                    name="department"
                    label="القسم"
                    defaultValue={person.departmentId ?? undefined}
                    options={departments.map((d) => [d.id, d.name] as const)}
                  />
                </Field>
              )}
            </>
          )}
          <FunctionChecks chosen={person?.functions} />
          <small>التغيير بيشتغل على طول، من غير ما يخرج ويدخل تاني.</small>
        </form>
      </Dialog>
      <Dialog
        open={open?.kind === "disable"}
        onOpenChange={close}
        icon={UserX}
        width={480}
        title={`وقّف حساب ${person?.name ?? ""}`}
        footer={
          <>
            <Button onClick={close}>إلغاء</Button>
            <span className="gap" />
            <Button
              primary
              disabled={busy}
              onClick={() => person && run(() => disable(person.id), finish(`حساب ${person.name} اتوقف`))}
            >
              وقّف الحساب
            </Button>
          </>
        }
      >
        <p className="body">هيخرج من السيستم فورًا ومش هيقدر يدخل. كل اللي عمله بيفضل متسجّل، وتقدر ترجّعه في أي وقت.</p>
      </Dialog>
      <Dialog
        open={open?.kind === "phone"}
        onOpenChange={close}
        icon={ShieldOff}
        width={480}
        title={`صفّر الدخول بخطوتين لـ ${person?.name ?? ""}`}
        footer={
          <>
            <Button onClick={close}>إلغاء</Button>
            <span className="gap" />
            <Button
              primary
              disabled={busy}
              onClick={() =>
                person && run(() => forgetPhone(person.id), finish(`${person.name} يقدر يدخل بكلمة المرور`))
              }
            >
              صفّره
            </Button>
          </>
        }
      >
        <p className="body">
          للي موبايله وأكواده الاحتياطية ضاعوا. اتأكد إن الطلب منه هو. هيخرج من كل الأجهزة، ويدخل بكلمة المرور بس لحد ما
          يشغّله تاني.
        </p>
      </Dialog>
      <ShareDialog
        open={open?.kind === "share"}
        close={close}
        pile={{ userId: person?.id ?? "" }}
        name={person?.name ?? ""}
      />
    </>
  );
}
