"use client";
import { AlarmClock, Clock, Sunrise, Timer } from "lucide-react";
import { useId, useState } from "react";
import { time } from "@/features/time/actions";
import { SNOOZE, snoozeUntil } from "@/lib/needs";
import { Menu } from "@/ui/menu";
import { Dialog } from "@/ui/overlays";
import { Button, Field, Input } from "@/ui/primitives";
import { useRun } from "@/ui/use-run";
import { putOff } from "./actions";

type LaterProps = {
  itemKey: string;
  title: string;
  text?: string;
  /** what the clock may be started on from the same menu */
  timed?: { customerId: string; taskId: string | null } | null;
};
/** "لاحقًا": in an hour, tomorrow morning, or a time of their own. For the bell and for the work on the board. */
export function Later({ itemKey, title, text, timed }: LaterProps) {
  const { run, busy, toast } = useRun();
  const [open, setOpen] = useState(false);
  const form = useId();
  // Beside the clock, "in an hour" alone could be read as starting it then.
  const when = (text: string) => (timed ? `أجّلها ل${text}` : text);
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
        label={`${timed ? "خطوات" : "لاحقًا"}: ${title}`}
        text={text}
        icon={text ? Clock : undefined}
        items={[
          ...(timed
            ? [
                {
                  label: "ابدأ العدّاد عليها",
                  icon: Timer,
                  onSelect: () =>
                    run(
                      () => time(timed),
                      () => toast(`العدّاد شغال على: ${title}`),
                    ),
                },
              ]
            : []),
          { label: when(SNOOZE.hour), icon: Clock, onSelect: () => later(snoozeUntil("hour")) },
          { label: when(SNOOZE.tomorrow), icon: Sunrise, onSelect: () => later(snoozeUntil("tomorrow")) },
          { label: when("وقت تختاره"), icon: AlarmClock, onSelect: () => setOpen(true) },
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
