"use client";
import { UserPlus } from "lucide-react";
import { type JobFunction, RESPONSIBLE, SLOT, type Slot, type Stage } from "@/lib/labels";
import { customers } from "@/lib/plural";
import { SLOT_FUNCTIONS } from "@/lib/policy";
import { Dialog } from "@/ui/overlays";
import { Button, EmptyState, Field, Select } from "@/ui/primitives";
import { useRun } from "@/ui/use-run";
import { assign } from "./actions";

export type Assignee = { id: string; name: string; functions: JobFunction[]; away?: boolean };
export type Assignment = {
  customers: { id: string; name: string; stage: Stage }[] /** left out: whatever each stage needs */;
  slot?: Slot;
};

/** Everyone who could take every one of these customers */
export function candidates(people: Assignee[], { customers, slot }: Assignment) {
  const slots = new Set(customers.map((c) => slot ?? RESPONSIBLE[c.stage]));
  return people.filter((p) => [...slots].every((s) => s && SLOT_FUNCTIONS[s].some((f) => p.functions.includes(f))));
}

type Props = { assignment: Assignment | null; people: Assignee[]; close: () => void; onDone?: () => void };
export function AssignDialog({ assignment, people, close, onDone }: Props) {
  const { run, busy, toast } = useRun();
  const list = assignment?.customers ?? [];
  const able = assignment ? candidates(people, assignment) : [];
  const slot =
    assignment?.slot ?? (list[0] && new Set(list.map((c) => c.stage)).size === 1 ? RESPONSIBLE[list[0].stage] : null);
  return (
    <Dialog
      open={assignment !== null}
      onOpenChange={close}
      icon={UserPlus}
      width={420}
      title={list.length === 1 ? `إسناد ${list[0]?.name}` : `إسناد ${customers(list.length)}`}
      note={slot ? SLOT[slot] : "كل عميل لمسؤول مرحلته"}
      footer={
        <>
          <Button onClick={close}>إلغاء</Button>
          <span className="gap" />
          <Button type="submit" form="assign" primary disabled={busy || !able.length}>
            إسناد
          </Button>
        </>
      }
    >
      <form
        id="assign"
        className="body"
        onSubmit={(e) => {
          e.preventDefault();
          const userId = String(new FormData(e.currentTarget).get("user"));
          run(
            () => assign({ customerIds: list.map((c) => c.id), userId, slot: assignment?.slot }),
            () => {
              toast(`بقوا مع ${able.find((p) => p.id === userId)?.name}`);
              close();
              onDone?.();
            },
          );
        }}
      >
        {able.length ? (
          <Field label="الموظف">
            <Select
              name="user"
              label="الموظف"
              options={able.map((p) => [p.id, p.away ? `${p.name} (في إجازة)` : p.name] as const)}
            />
          </Field>
        ) : (
          <EmptyState title="مفيش حد ينفع ياخدهم كلهم">
            اختار عملاء من مرحلة واحدة، أو كلّم مدير القسم المسؤول.
          </EmptyState>
        )}
      </form>
    </Dialog>
  );
}
