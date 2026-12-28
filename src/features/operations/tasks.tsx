"use client";
import { CalendarClock, Check, CircleCheckBig, ListPlus, Plus, Timer, Trash2, Undo2 } from "lucide-react";
import { type ReactNode, useOptimistic, useState } from "react";
import { time } from "@/features/time/actions";
import { cairoDay, formatDay } from "@/lib/dates";
import { daysBetween } from "@/lib/journey";
import { WORKING } from "@/lib/labels";
import { tasks as countTasks, days } from "@/lib/plural";
import type { CustomerFile } from "@/server/domain/customer-file";
import type { CustomerTasks, MyTask, TaskTarget } from "@/server/domain/operations";
import Link from "@/ui/link";
import { Menu } from "@/ui/menu";
import { Dialog } from "@/ui/overlays";
import { Button, Chip, EmptyState, Field, Input, Select } from "@/ui/primitives";
import { useRun } from "@/ui/use-run";
import { add, closeService, finish, move, remove, reopenService } from "./actions";
import styles from "./operations.module.css";

const NONE: string[] = [];
const OTHER = "other";

export function Due({ day }: { day: string | null }) {
  if (!day) return null;
  const left = daysBetween(cairoDay(), day);
  if (left < 0) return <Chip tone="bad">متأخرة {days(-left)}</Chip>;
  if (left === 0) return <Chip tone="warn">النهارده</Chip>;
  return <Chip>{left === 1 ? "بكرة" : formatDay(new Date(day))}</Chip>;
}

type Item = { id: string; title: string; dueOn: string | null; branch: string | null; doneAt?: Date | null };
type RowProps = {
  customerId: string;
  task: Item;
  /** a second line: the customer, or who finished it */
  about?: ReactNode;
  editable: boolean;
  busy?: boolean;
  onToggle: () => void;
};
export function TaskRow({ customerId, task, about, editable, busy, onToggle }: RowProps) {
  const { run, toast } = useRun();
  const [moving, setMoving] = useState(false);
  const done = Boolean(task.doneAt);
  return (
    <li className={styles.task}>
      {/* biome-ignore lint/a11y/useSemanticElements: styled as in the design system */}
      <button
        type="button"
        role="checkbox"
        aria-checked={done}
        aria-label={task.title}
        disabled={!editable || busy}
        onClick={onToggle}
      >
        <i>
          <Check size={12} strokeWidth={3.5} />
        </i>
        <span>{task.title}</span>
      </button>
      {(about || task.branch) && (
        <small className={styles.about}>
          {about}
          {about && task.branch && " · "}
          {task.branch}
        </small>
      )}
      {!done && <Due day={task.dueOn} />}
      {!done && editable && (
        <Menu
          label={`خطوات ${task.title}`}
          items={[
            {
              label: "ابدأ العدّاد عليها",
              icon: Timer,
              onSelect: () =>
                run(
                  () => time({ customerId, taskId: task.id }),
                  () => toast(`العدّاد شغال على: ${task.title}`),
                ),
            },
            { label: "غيّر الموعد", icon: CalendarClock, onSelect: () => setMoving(true) },
            { label: "شيل المهمة", icon: Trash2, onSelect: () => run(() => remove({ customerId, id: task.id })) },
          ]}
        />
      )}
      <MoveDialog open={moving} close={() => setMoving(false)} customerId={customerId} task={task} />
    </li>
  );
}

type MoveProps = { open: boolean; close: () => void; customerId: string; task: Item };
function MoveDialog({ open, close, customerId, task }: MoveProps) {
  const { run, busy } = useRun();
  const today = cairoDay();
  return (
    <Dialog
      open={open}
      onOpenChange={close}
      icon={CalendarClock}
      width={400}
      title="غيّر الموعد"
      note={task.title}
      footer={
        <Button type="submit" form={`move-${task.id}`} primary disabled={busy}>
          احفظ
        </Button>
      }
    >
      <form
        id={`move-${task.id}`}
        className="body"
        onSubmit={(e) => {
          e.preventDefault();
          const dueOn = String(new FormData(e.currentTarget).get("due"));
          run(() => move({ customerId, id: task.id, dueOn }), close);
        }}
      >
        <Field label="الموعد الجديد">
          <Input
            type="date"
            name="due"
            min={today}
            defaultValue={task.dueOn && task.dueOn > today ? task.dueOn : today}
          />
        </Field>
      </form>
    </Dialog>
  );
}

type FormProps = {
  id?: string;
  targets: TaskTarget[];
  templates: { id: string; name: string }[];
  onAdded?: () => void;
  /** when the button that saves is outside the form, whoever draws it has to know that it is saving */
  runner?: ReturnType<typeof useRun>;
  children?: (busy: boolean) => ReactNode;
};
/** One of the ready tasks or a free line, for a branch or the whole customer, with or without a day */
export function TaskForm({ id, targets, templates, onAdded, runner, children }: FormProps) {
  const own = useRun();
  const { run, busy, toast } = runner ?? own;
  const [target, setTarget] = useState(targets[0]?.id);
  const [what, setWhat] = useState(templates[0]?.id ?? OTHER);
  const customer = targets.find((t) => t.id === target) ?? targets[0];
  if (!customer) return null;
  return (
    <form
      id={id}
      className={styles.form}
      onSubmit={(e) => {
        e.preventDefault();
        const form = e.currentTarget;
        const data = new FormData(form);
        const get = (key: string) => String(data.get(key) ?? "");
        run(
          () =>
            add({
              customerId: customer.id,
              templateId: what === OTHER ? "" : what,
              title: get("title"),
              branchId: get("branch"),
              dueOn: get("due"),
            }),
          () => {
            form.reset();
            toast("المهمة اتضافت");
            onAdded?.();
          },
        );
      }}
    >
      {targets.length > 1 && (
        <Field label="العميل">
          <Select
            label="العميل"
            value={customer.id}
            onChange={(e) => setTarget(e.target.value)}
            options={targets.map((t) => [t.id, t.name] as const)}
          />
        </Field>
      )}
      <Field label="المهمة">
        <Select
          label="المهمة"
          value={what}
          onChange={(e) => setWhat(e.target.value)}
          options={[...templates.map((t) => [t.id, t.name] as const), [OTHER, "حاجة تانية…"]]}
        />
      </Field>
      {what === OTHER && (
        <Field label="اكتبها">
          <Input name="title" required minLength={2} maxLength={200} placeholder="مثلًا: تعديل مواعيد رمضان" />
        </Field>
      )}
      <Field label="الفرع">
        <Select
          key={customer.id}
          name="branch"
          label="الفرع"
          options={[["", "للعميل كله"], ...customer.branches.map((b) => [b.id, b.name] as const)]}
        />
      </Field>
      <Field label="الموعد">
        <Input type="date" name="due" min={cairoDay()} defaultValue={cairoDay()} />
      </Field>
      {children?.(busy)}
    </form>
  );
}

/** Somebody's own work across customers. A tick shows at once; the row leaves when the server has it. */
export function MyTasks({ tasks, about }: { tasks: MyTask[]; about?: (task: MyTask) => ReactNode }) {
  const { run, busy, toast } = useRun();
  const [gone, hide] = useOptimistic(NONE, (ids, id: string) => [...ids, id]);
  return (
    <ul className={`ticks ${styles.tasks}`}>
      {tasks.map((t) => (
        <TaskRow
          key={t.id}
          customerId={t.customer.id}
          task={gone.includes(t.id) ? { ...t, doneAt: new Date() } : t}
          about={
            about?.(t) ?? (
              <Link className="link" href={`/customers/${t.customer.id}?tab=tasks`}>
                {t.customer.name}
              </Link>
            )
          }
          editable
          busy={busy}
          onToggle={() =>
            run(
              () => {
                hide(t.id);
                return finish({ customerId: t.customer.id, id: t.id, done: true });
              },
              () => toast(`خلصت: ${t.title}`),
            )
          }
        />
      ))}
    </ul>
  );
}

type Props = { file: CustomerFile; tasks: CustomerTasks; templates: { id: string; name: string }[] };
export function Tasks({ file, tasks, templates }: Props) {
  const { run, busy, toast } = useRun();
  const [adding, setAdding] = useState(false);
  const [flipped, flip] = useOptimistic(NONE, (ids, id: string) => [...ids, id]);
  const working = WORKING.includes(file.stage);
  const editable = working && file.abilities.work;
  // A tick moves only when the server has it; until then the row stays put with the new mark.
  const mark = <T extends Item>(t: T) => (flipped.includes(t.id) ? { ...t, doneAt: t.doneAt ? null : new Date() } : t);
  const toggle = (t: Item) =>
    run(() => {
      flip(t.id);
      return finish({ customerId: file.id, id: t.id, done: !t.doneAt });
    });
  const open = tasks.open.map(mark);
  const done = tasks.done.map(mark);
  return (
    <div className="stack">
      <div className="between">
        <h2>المهام</h2>
        {working && file.abilities.request && !file.expired && (
          <Button icon={adding ? Undo2 : ListPlus} aria-expanded={adding} onClick={() => setAdding(!adding)}>
            {adding ? "اقفل" : "مهمة جديدة"}
          </Button>
        )}
      </div>
      {file.expired && <small>الاشتراك انتهى، فمفيش مهام جديدة لحد ما يتجدد. المفتوح تقدر تخلّصه.</small>}
      {adding && (
        <TaskForm targets={[{ id: file.id, name: file.name, branches: file.branches }]} templates={templates}>
          {(saving) => (
            <Button type="submit" primary icon={Plus} disabled={saving}>
              ضيف
            </Button>
          )}
        </TaskForm>
      )}
      {open.length > 0 && (
        <ul className={`ticks ${styles.tasks}`}>
          {open.map((t) => (
            <TaskRow
              key={t.id}
              customerId={file.id}
              task={t}
              editable={editable}
              busy={busy}
              onToggle={() => toggle(t)}
            />
          ))}
        </ul>
      )}
      {!open.length && !adding && (
        <EmptyState icon={CircleCheckBig} title={done.length ? "كل المهام خلصت" : "لسه مفيش مهام"}>
          {working
            ? undefined
            : file.stage === "done"
              ? "الشغل مع العميل ده خلص."
              : "المهام بتبدأ بعد ما التجهيز يكتمل."}
        </EmptyState>
      )}
      {done.length > 0 && (
        <details className={styles.done}>
          <summary>
            اللي خلص: {countTasks(tasks.finished)}
            {tasks.finished > done.length && ` (آخر ${done.length} بس)`}
          </summary>
          <ul className={`ticks ${styles.tasks}`}>
            {done.map((t) => (
              <TaskRow
                key={t.id}
                customerId={file.id}
                task={t}
                about={t.doneAt && `${t.doneBy ?? ""} ${formatDay(t.doneAt)}`}
                editable={editable}
                busy={busy}
                onToggle={() => toggle(t)}
              />
            ))}
          </ul>
        </details>
      )}
      {file.stage === "one_time" && file.abilities.work && (
        <Button
          icon={CircleCheckBig}
          disabled={busy || open.length > 0 || file.issues.open > 0}
          onClick={() =>
            run(
              () => closeService(file.id),
              () => toast("الخدمة اتقفلت، والعميل بقى في «تم الانتهاء»"),
            )
          }
        >
          الخدمة خلصت، اقفلها
        </Button>
      )}
      {file.stage === "done" && file.abilities.assign && (
        <Button icon={Undo2} disabled={busy} onClick={() => run(() => reopenService(file.id))}>
          رجّعه للتشغيل
        </Button>
      )}
    </div>
  );
}
