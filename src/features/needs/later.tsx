"use client";
import { AlarmClock, Clock, Sunrise } from "lucide-react";
import { useId, useState } from "react";
import { SNOOZE, snoozeUntil } from "@/lib/needs";
import { Menu } from "@/ui/menu";
import { Dialog } from "@/ui/overlays";
import { Button, Field, Input } from "@/ui/primitives";
import { useRun } from "@/ui/use-run";
import { putOff } from "./actions";

/** "لاحقًا": in an hour, tomorrow morning, or a time of their own. For the bell and for the work on the board. */
export function Later({ itemKey, title, text }: { itemKey: string; title: string; text?: string }) {
  const { run, busy, toast } = useRun();
  const [open, setOpen] = useState(false);
  const form = useId();
  const later = (until: Date) =>
    run(
      () => putOff({ key: itemKey, until: until.toISOString() }),
      () => {
        toast("هترجعلك في وقتها");
        setOpen(false);
      },
    );
  return (
    <>
      <Menu
        label={`لاحقًا: ${title}`}
        text={text}
        icon={text ? Clock : undefined}
        items={[
          { label: SNOOZE.hour, icon: Clock, onSelect: () => later(snoozeUntil("hour")) },
          { label: SNOOZE.tomorrow, icon: Sunrise, onSelect: () => later(snoozeUntil("tomorrow")) },
          { label: "وقت تختاره", icon: AlarmClock, onSelect: () => setOpen(true) },
        ]}
      />
      <Dialog
        open={open}
        onOpenChange={setOpen}
        icon={AlarmClock}
        width={380}
        title="ترجعلك إمتى؟"
        footer={
          <Button type="submit" form={form} primary disabled={busy}>
            أجّلها
          </Button>
        }
      >
        <form
          id={form}
          className="body"
          onSubmit={(e) => {
            e.preventDefault();
            later(new Date(String(new FormData(e.currentTarget).get("until"))));
          }}
        >
          <Field label="اليوم والساعة">
            <Input type="datetime-local" name="until" required />
          </Field>
        </form>
      </Dialog>
    </>
  );
}
