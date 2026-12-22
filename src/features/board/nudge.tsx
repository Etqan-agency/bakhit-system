"use client";
import { BellRing } from "lucide-react";
import { Dialog } from "@/ui/overlays";
import { Button, Field, Input } from "@/ui/primitives";
import { useRun } from "@/ui/use-run";
import { nudge } from "./actions";

export function NudgeDialog({ person, close }: { person: { id: string; name: string } | null; close: () => void }) {
  const { run, busy, toast } = useRun();
  return (
    <Dialog
      open={person !== null}
      onOpenChange={close}
      icon={BellRing}
      width={440}
      title={`نكزة لـ ${person?.name ?? ""}`}
      note="تنبيه خفيف بيوصله في الجرس"
      footer={
        <>
          <Button onClick={close}>إلغاء</Button>
          <span className="gap" />
          <Button type="submit" form="nudge" primary icon={BellRing} disabled={busy}>
            ابعت
          </Button>
        </>
      }
    >
      <form
        id="nudge"
        className="body"
        onSubmit={(e) => {
          e.preventDefault();
          if (!person) return;
          const text = String(new FormData(e.currentTarget).get("text"));
          run(
            () => nudge({ userId: person.id, text }),
            () => {
              close();
              toast(`وصلت لـ ${person.name}`);
            },
          );
        }}
      >
        <Field label="كلمة معاها (اختياري)">
          <Input name="text" maxLength={140} placeholder="محتاج مساعدة في حاجة؟" />
        </Field>
      </form>
    </Dialog>
  );
}
