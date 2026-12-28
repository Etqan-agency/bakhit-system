"use client";
import { UserRoundPlus } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { SOURCE, type Source } from "@/lib/labels";
import { Dialog } from "@/ui/overlays";
import { Button, Field, Input, Select } from "@/ui/primitives";
import { useRun } from "@/ui/use-run";
import { create } from "./actions";
import type { Assignee } from "./assign-dialog";

type Props = { services: { id: string; name: string }[]; people: Assignee[] };
/** As they were when the window opened: one that is switched off meanwhile is refused with its reason, not left out quietly. */
function Wanted({ services }: Pick<Props, "services">) {
  const [offered] = useState(services);
  return (
    <div className="checks">
      {offered.map((s) => (
        <label key={s.id}>
          <input type="checkbox" name="services" value={s.id} />
          {s.name}
        </label>
      ))}
    </div>
  );
}
export function NewCustomer({ services, people }: Props) {
  const router = useRouter();
  const { run, busy, toast } = useRun();
  const [open, setOpen] = useState(false);
  const [twin, setTwin] = useState<string | null>(null);
  const sellers = people.filter((p) => p.functions.includes("sales"));
  const toggle = (next: boolean) => {
    setTwin(null);
    setOpen(next);
  };
  return (
    <>
      <Button primary icon={UserRoundPlus} onClick={() => toggle(true)}>
        عميل جديد
      </Button>
      <Dialog
        open={open}
        onOpenChange={toggle}
        icon={UserRoundPlus}
        width={520}
        title="عميل جديد"
        note="هيبدأ في المبيعات"
        footer={
          <>
            <Button onClick={() => toggle(false)}>إلغاء</Button>
            <span className="gap" />
            <Button type="submit" form="new-customer" primary disabled={busy}>
              {twin ? "ضيفه برضه" : "ضيف العميل"}
            </Button>
          </>
        }
      >
        <form
          id="new-customer"
          className="body"
          onSubmit={(e) => {
            e.preventDefault();
            const data = new FormData(e.currentTarget);
            const text = (key: string) => String(data.get(key) ?? "");
            run(
              () =>
                create({
                  name: text("name"),
                  source: text("source") as Source,
                  contactName: text("contactName"),
                  phone: text("phone"),
                  serviceIds: data.getAll("services").map(String),
                  ownerId: text("owner") || undefined,
                  samePhone: twin !== null,
                }),
              (created) => {
                if (!created.id) return setTwin(created.twin);
                toggle(false);
                toast("العميل اتضاف");
                router.push(`/customers/${created.id}`);
              },
            );
          }}
        >
          <Field label="اسم العميل أو النشاط">
            <Input name="name" required minLength={2} maxLength={120} />
          </Field>
          <div className="g2">
            <Field label="جهة الاتصال">
              <Input name="contactName" required minLength={2} maxLength={120} />
            </Field>
            <Field label="الموبايل">
              <Input
                name="phone"
                type="tel"
                dir="ltr"
                required
                placeholder="01012345678"
                onChange={() => setTwin(null)}
              />
            </Field>
            <Field label="جه منين">
              <Select name="source" label="جه منين" required options={[["", "اختار"], ...Object.entries(SOURCE)]} />
            </Field>
            {sellers.length > 0 && (
              <Field label="مسؤول المبيعات">
                <Select
                  name="owner"
                  label="مسؤول المبيعات"
                  options={[["", "بعدين"], ...sellers.map((p) => [p.id, p.name] as const)]}
                />
              </Field>
            )}
          </div>
          <fieldset className="fieldset">
            <legend>الخدمات المطلوبة</legend>
            <Wanted services={services} />
          </fieldset>
          {twin && (
            <p className="form-error" role="alert">
              الرقم ده متسجّل للعميل «{twin}». اتأكد إنه مش نفس العميل قبل ما تكمّل.
            </p>
          )}
        </form>
      </Dialog>
    </>
  );
}
