"use client";
import {
  AlarmClock,
  FileUp,
  MapPin,
  MessagesSquare,
  Pencil,
  Plus,
  StickyNote,
  Trash2,
  UserPlus,
  X,
} from "lucide-react";
import { useRouter } from "next/navigation";
import { type DragEvent, useState } from "react";
import { doneReminder } from "@/features/needs/actions";
import { NoteDialog, RemindDialog } from "@/features/needs/forms";
import { TimeButton } from "@/features/time/clock";
import { formatDay } from "@/lib/dates";
import type { Gap } from "@/lib/journey";
import { SLOT, type Slot } from "@/lib/labels";
import { NOTE_KIND } from "@/lib/needs";
import { displayPhone } from "@/lib/phone";
import { RECEIPT_TYPES } from "@/lib/receipt";
import type { CustomerFile, customerFiles } from "@/server/domain/customer-file";
import { Switch, Tabs } from "@/ui/interactive";
import Link from "@/ui/link";
import { Menu } from "@/ui/menu";
import { Dialog, useToast } from "@/ui/overlays";
import { Avatar, Button, Chip, EmptyState, Field, IconButton, Input, Pit } from "@/ui/primitives";
import { useReload } from "@/ui/use-reload";
import { useRun } from "@/ui/use-run";
import { claim, dropBranch, dropContact, putBranch, putContact, rename, setService } from "./actions";
import { AssignDialog, type Assignee, type Assignment } from "./assign-dialog";
import { OutLink } from "./bits";
import styles from "./customers.module.css";
import { UpdateForm } from "./update-form";

const values = (form: HTMLFormElement) => {
  const data = new FormData(form);
  return (key: string) => String(data.get(key) ?? "");
};

export const TABS = [
  ["overview", "نظرة عامة"],
  ["payments", "الدفعات"],
  ["onboarding", "التجهيز"],
  ["tasks", "المهام"],
  ["issues", "المشكلات"],
  ["subscription", "الاشتراك"],
  ["branches", "الفروع"],
  ["files", "الملفات"],
  ["story", "القصة الكاملة"],
] as const;
export type FileTab = (typeof TABS)[number][0];
const STAGED: FileTab[] = ["payments", "onboarding", "tasks", "issues", "subscription"];

export function FileTabs({ id, tab, counts }: { id: string; tab: FileTab; counts: Partial<Record<FileTab, number>> }) {
  const router = useRouter();
  return (
    <Tabs
      label="أقسام الملف"
      value={tab}
      onChange={(next) =>
        router.replace(`/customers/${id}${next === "overview" ? "" : `?tab=${next}`}`, { scroll: false })
      }
      // A stage the customer has not reached yet has nothing to show.
      options={TABS.filter(([key]) => !STAGED.includes(key) || counts[key] !== undefined).map(
        ([key, label]) => [key, label, counts[key]] as const,
      )}
    />
  );
}

export function FileTools({ file, me, timing }: { file: CustomerFile; me: string; timing: Date | null }) {
  const { run, busy } = useRun();
  const [open, setOpen] = useState<"update" | "rename" | "remind" | "note" | null>(null);
  const close = () => setOpen(null);
  const owners = [...new Map(file.slots.flatMap((s) => (s.owner ? [[s.owner.id, s.owner.name] as const] : [])))];
  const room = file.roomId && (
    <Link className="btn" href={`/chat/${file.roomId}`}>
      <MessagesSquare size={15} />
      غرفة الفريق
    </Link>
  );
  const remind = (
    <Button icon={AlarmClock} onClick={() => setOpen("remind")}>
      ذكّرني
    </Button>
  );
  const remindDialog = <RemindDialog open={open === "remind"} close={close} customer={file} />;
  if (!file.abilities.update) {
    return (
      <>
        {room}
        {remind}
        {remindDialog}
      </>
    );
  }
  return (
    <>
      <Menu label="خطوات تانية" items={[{ label: "تعديل الاسم", icon: Pencil, onSelect: () => setOpen("rename") }]} />
      {room}
      {remind}
      <TimeButton customerId={file.id} running={timing} />
      <Button icon={StickyNote} onClick={() => setOpen("note")}>
        ملاحظة لموظف
      </Button>
      {remindDialog}
      <NoteDialog open={open === "note"} close={close} customer={file} people={owners.filter(([id]) => id !== me)} />
      <Button primary icon={Plus} onClick={() => setOpen("update")}>
        سجّل تحديث
      </Button>
      <Dialog open={open === "update"} onOpenChange={close} icon={Plus} width={460} title="سجّل تحديث" note={file.name}>
        <div className="body" style={{ paddingBottom: 16 }}>
          <UpdateForm customerId={file.id} onSaved={close} />
        </div>
      </Dialog>
      <Dialog
        open={open === "rename"}
        onOpenChange={close}
        icon={Pencil}
        width={420}
        title="تعديل اسم العميل"
        footer={
          <Button type="submit" form="rename" primary disabled={busy}>
            احفظ
          </Button>
        }
      >
        <form
          id="rename"
          className="body"
          onSubmit={(e) => {
            e.preventDefault();
            const name = values(e.currentTarget)("name");
            run(() => rename({ customerId: file.id, name }), close);
          }}
        >
          <Field label="الاسم">
            <Input name="name" required minLength={2} maxLength={120} defaultValue={file.name} />
          </Field>
        </form>
      </Dialog>
    </>
  );
}

/** What is missing, each with the shortest way to fill it */
export function Gaps({ file, fixPhone }: { file: CustomerFile; fixPhone: boolean }) {
  const router = useRouter();
  const [phone, setPhone] = useState(fixPhone && file.abilities.update);
  if (!file.gaps.length) return null;
  const fix: Record<Gap, () => void> = {
    phone: () => setPhone(true),
    branch: () => router.replace(`/customers/${file.id}?tab=branches`, { scroll: false }),
    receipt: () => router.replace(`/customers/${file.id}?tab=files`, { scroll: false }),
    service: () => document.getElementById("services")?.scrollIntoView({ behavior: "smooth", block: "center" }),
  };
  return (
    <div className="stack">
      <h2>
        باقي <span className="num">{file.gaps.length}</span> عشان يكتمل ملف العميل
      </h2>
      {file.gaps.map((g) => (
        <div key={g.key} className="stat-row">
          <span className="duo">{g.label}</span>
          {file.abilities.update && (
            <button type="button" className="link" onClick={fix[g.key]}>
              سجّل دلوقتي
            </button>
          )}
        </div>
      ))}
      <ContactDialog
        customerId={file.id}
        contact={phone ? (file.primary ?? "new") : null}
        close={() => setPhone(false)}
      />
    </div>
  );
}

type Contact = CustomerFile["contacts"][number];
function ContactDialog({
  customerId,
  contact,
  close,
}: {
  customerId: string;
  contact: Contact | "new" | null;
  close: () => void;
}) {
  const { run, busy, toast } = useRun();
  const current = contact === "new" || contact === null ? null : contact;
  return (
    <Dialog
      open={contact !== null}
      onOpenChange={close}
      icon={UserPlus}
      width={460}
      title={current ? `تعديل ${current.name}` : "جهة اتصال جديدة"}
      footer={
        <>
          {current && !current.isPrimary && (
            <Button
              icon={Trash2}
              disabled={busy}
              onClick={() =>
                run(
                  () => dropContact({ customerId, id: current.id }),
                  () => {
                    toast(`${current.name} اتشال`);
                    close();
                  },
                )
              }
            >
              شيله
            </Button>
          )}
          <span className="gap" />
          <Button type="submit" form="contact" primary disabled={busy}>
            احفظ
          </Button>
        </>
      }
    >
      <form
        id="contact"
        className="body"
        onSubmit={(e) => {
          e.preventDefault();
          const get = values(e.currentTarget);
          run(
            () =>
              putContact({
                customerId,
                id: current?.id,
                name: get("name"),
                title: get("title"),
                phone: get("phone"),
                email: get("email"),
                isPrimary: Boolean(current?.isPrimary) || get("primary") === "on",
                was: current ?? undefined,
              }),
            close,
          );
        }}
      >
        <div className="g2">
          <Field label="الاسم">
            <Input name="name" required minLength={2} maxLength={120} defaultValue={current?.name} />
          </Field>
          <Field label="الوظيفة">
            <Input name="title" maxLength={120} defaultValue={current?.title ?? ""} />
          </Field>
          <Field label="الموبايل">
            <Input name="phone" type="tel" dir="ltr" defaultValue={current?.phone ? displayPhone(current.phone) : ""} />
          </Field>
          <Field label="البريد">
            <Input name="email" type="email" dir="ltr" defaultValue={current?.email ?? ""} />
          </Field>
        </div>
        {!current?.isPrimary && (
          <label className={styles.primary}>
            <input type="checkbox" name="primary" />
            هو اللي بنكلّمه الأول
          </label>
        )}
      </form>
    </Dialog>
  );
}

export function Contacts({ file }: { file: CustomerFile }) {
  const [editing, setEditing] = useState<Contact | "new" | null>(null);
  const editable = file.abilities.update;
  return (
    <>
      <div className="between">
        <h2>جهات الاتصال</h2>
        {editable && <IconButton icon={Plus} label="ضيف جهة اتصال" onClick={() => setEditing("new")} />}
      </div>
      {file.contacts.map((c) => (
        <div key={c.id} className="between">
          <span className="duo">
            <strong>{c.name}</strong>
            <small>
              {[c.isPrimary && "الأساسي", c.title].filter(Boolean).join(" · ")}
              {c.phone && (
                <>
                  {" "}
                  <bdi className="num">{displayPhone(c.phone)}</bdi>
                </>
              )}
            </small>
          </span>
          {editable && <IconButton icon={Pencil} label={`عدّل ${c.name}`} onClick={() => setEditing(c)} />}
        </div>
      ))}
      <ContactDialog customerId={file.id} contact={editing} close={() => setEditing(null)} />
    </>
  );
}

export function Owners({ file, people }: { file: CustomerFile; people: Assignee[] }) {
  const { run, busy, toast } = useRun();
  const [assignment, setAssignment] = useState<Assignment | null>(null);
  const customer = { id: file.id, name: file.name, stage: file.stage };
  const ask = (slot: Slot) => setAssignment({ customers: [customer], slot });
  return (
    <>
      <h2>المسؤولين</h2>
      {file.slots.map(({ slot, owner, claimable }) => (
        <div key={slot} className="between">
          <span className="row">
            {owner && <Avatar name={owner.name} />}
            <span className="duo">
              <strong>{owner?.name ?? "لسه محدش"}</strong>
              <small>{SLOT[slot]}</small>
            </span>
          </span>
          {file.abilities.assign && people.length > 0 ? (
            <Button onClick={() => ask(slot)}>{owner ? "تغيير" : "إسناد"}</Button>
          ) : (
            claimable && (
              <Button
                primary
                disabled={busy}
                onClick={() =>
                  run(
                    () => claim({ customerId: file.id, slot }),
                    () => toast("بقى معاك"),
                  )
                }
              >
                استلام
              </Button>
            )
          )}
        </div>
      ))}
      <AssignDialog assignment={assignment} people={people} close={() => setAssignment(null)} />
    </>
  );
}

export function Services({ file }: { file: CustomerFile }) {
  const { run, busy } = useRun();
  return (
    <div className="stack" id="services">
      <h2>الخدمات</h2>
      {file.services.map((s) =>
        file.abilities.update ? (
          <div key={s.id} className="between">
            {s.name}
            <Switch
              label={s.name}
              checked={s.on}
              onChange={(on) => !busy && run(() => setService({ customerId: file.id, serviceId: s.id, on }))}
            />
          </div>
        ) : (
          s.on && <span key={s.id}>{s.name}</span>
        ),
      )}
    </div>
  );
}

/** What colleagues asked of each other about this customer, and what came back */
export const Notes = ({ notes }: { notes: CustomerFile["notes"] }) => (
  <>
    <h2>ملاحظات بين الفريق</h2>
    {notes.map((n) => (
      <div key={n.id} className="fact">
        <p>{n.body}</p>
        {n.reply && <p>↩ {n.reply}</p>}
        <small>
          {NOTE_KIND[n.kind]} لـ {n.to} · {formatDay(n.at)} · {n.doneAt ? "خلصت" : "لسه مفتوحة"}
        </small>
      </div>
    ))}
  </>
);

/** The actor's own, waiting for their morning */
export function Reminders({ file }: { file: CustomerFile }) {
  const { run, busy } = useRun();
  return (
    <>
      <h2>هفكّرك</h2>
      {file.reminders.map((r) => (
        <div key={r.id} className="between">
          <span className="duo">
            <strong>{formatDay(r.at)}</strong>
            {r.note && <small>{r.note}</small>}
          </span>
          <IconButton
            icon={X}
            label={`الغي تذكير ${formatDay(r.at)}`}
            disabled={busy}
            onClick={() => run(() => doneReminder(r.id))}
          />
        </div>
      ))}
    </>
  );
}

type Branch = CustomerFile["branches"][number];
export function Branches({ file }: { file: CustomerFile }) {
  const { run, busy } = useRun();
  const [editing, setEditing] = useState<Branch | "new" | null>(null);
  const current = editing === "new" || editing === null ? null : editing;
  const close = () => setEditing(null);
  return (
    <>
      <div className="between">
        <h2>الفروع</h2>
        {file.abilities.update && (
          <Button icon={Plus} onClick={() => setEditing("new")}>
            فرع جديد
          </Button>
        )}
      </div>
      {file.branches.map((b) => (
        <div key={b.id} className="stat-row">
          <Pit icon={MapPin} />
          <span className="duo">
            <strong>{b.name}</strong>
            <small>{b.city ?? "من غير محافظة"}</small>
          </span>
          {b.mapsUrl && <OutLink href={b.mapsUrl}>الخريطة</OutLink>}
          {file.abilities.update && <IconButton icon={Pencil} label={`عدّل ${b.name}`} onClick={() => setEditing(b)} />}
        </div>
      ))}
      {!file.branches.length && (
        <EmptyState icon={MapPin} title="لسه مفيش فروع">
          كل فرع هيتجهّز ويتشغّل لوحده، فسجّلهم من بدري.
        </EmptyState>
      )}
      <Dialog
        open={editing !== null}
        onOpenChange={close}
        icon={MapPin}
        width={440}
        title={current ? `تعديل ${current.name}` : "فرع جديد"}
        footer={
          <>
            {current && file.deal?.column !== "won" && (
              <Button
                icon={Trash2}
                disabled={busy}
                onClick={() => run(() => dropBranch({ customerId: file.id, id: current.id }), close)}
              >
                شيله
              </Button>
            )}
            <span className="gap" />
            <Button type="submit" form="branch" primary disabled={busy}>
              احفظ
            </Button>
          </>
        }
      >
        <form
          id="branch"
          className="body"
          onSubmit={(e) => {
            e.preventDefault();
            const get = values(e.currentTarget);
            const input = {
              customerId: file.id,
              id: current?.id,
              name: get("name"),
              city: get("city"),
              mapsUrl: get("mapsUrl"),
              was: current ?? undefined,
            };
            run(() => putBranch(input), close);
          }}
        >
          <Field label="اسم الفرع">
            <Input
              name="name"
              required
              minLength={2}
              maxLength={120}
              defaultValue={current?.name}
              placeholder="فرع المعادي"
            />
          </Field>
          <Field label="المحافظة">
            <Input name="city" maxLength={80} defaultValue={current?.city ?? ""} />
          </Field>
          <Field label="لينك خرائط جوجل">
            <Input
              name="mapsUrl"
              type="url"
              dir="ltr"
              defaultValue={current?.mapsUrl ?? ""}
              placeholder="https://maps.app.goo.gl/…"
            />
          </Field>
        </form>
      </Dialog>
    </>
  );
}

const size = (bytes: number) =>
  bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`;

type StoredFile = Awaited<ReturnType<typeof customerFiles>>[number];
export function Files({ file, files }: { file: CustomerFile; files: StoredFile[] }) {
  const reload = useReload();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const [over, setOver] = useState(false);
  const needsReceipt = file.gaps.some((g) => g.key === "receipt");

  const upload = async (list: FileList | null, receipt = false) => {
    if (!list?.length) return;
    setBusy(true);
    let sent = 0;
    const refused: string[] = [];
    for (const one of list) {
      const body = new FormData();
      body.set("file", one);
      if (receipt) body.set("receipt", "1");
      // One that is refused does not hold back the others. Without a connection there is nothing to try.
      const response: Response | null = navigator.onLine
        ? await fetch(`/api/customers/${file.id}/files`, { method: "POST", body }).catch(() => null)
        : null;
      if (response?.ok) sent++;
      else {
        const { error } = (await response?.json().catch(() => null)) ?? {};
        refused.push(`${one.name}: ${error ?? "ما اترفعش. جرّب تاني."}`);
      }
    }
    if (refused.length) toast(refused.join("\n"), { bad: true });
    else toast(receipt ? "الإيصال اتسجّل" : "اترفع");
    setBusy(false);
    // Loading the page again without a connection would replace it with the browser's error page.
    if (sent) reload();
  };
  const picker = (label: string, receipt: boolean) => (
    <label className={`btn file-pick ${receipt ? "primary" : ""}`} aria-disabled={busy}>
      <FileUp size={15} />
      {label}
      <input
        type="file"
        multiple={!receipt}
        accept={receipt ? RECEIPT_TYPES : undefined}
        disabled={busy}
        onChange={(e) => {
          upload(e.target.files, receipt).then(() => {
            e.target.value = "";
          });
        }}
      />
    </label>
  );
  const drag = (e: DragEvent, inside: boolean) => {
    e.preventDefault();
    setOver(inside && file.abilities.update);
  };

  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: dropping is a shortcut; the buttons do the same
    <div
      className={`stack ${styles.drop}`}
      data-over={over}
      onDragOver={(e) => drag(e, true)}
      onDragLeave={(e) => drag(e, false)}
      onDrop={(e) => {
        drag(e, false);
        if (file.abilities.update && !busy) upload(e.dataTransfer.files);
      }}
    >
      <div className="between">
        <h2>الملفات</h2>
        {file.abilities.update && (
          <span className="row">
            {needsReceipt && picker("إيصال الدفع", true)}
            {picker(busy ? "بيترفع…" : "ارفع ملفات", false)}
          </span>
        )}
      </div>
      {files.map((f) => (
        <a key={f.id} className="stat-row" href={`/api/files/${f.id}`} target="_blank" rel="noreferrer">
          <span className="duo">
            <strong>
              <bdi>{f.name}</bdi>
            </strong>
            <small>
              {f.by} · {formatDay(f.at)} · <bdi className="num">{size(f.size)}</bdi>
            </small>
          </span>
          {f.id === file.deal?.receiptFileId && <Chip tone="good">إيصال الدفع</Chip>}
        </a>
      ))}
      {!files.length && (
        <EmptyState icon={FileUp} title="لسه مفيش ملفات">
          اللوجو والعقود والصور والإيصالات بتتحفظ هنا. تقدر تسحبهم وترميهم في المكان ده.
        </EmptyState>
      )}
    </div>
  );
}
