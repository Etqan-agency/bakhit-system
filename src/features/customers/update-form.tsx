"use client";
import { Send } from "lucide-react";
import { useRef, useState } from "react";
import { ACTIVITY, type ActivityType } from "@/lib/labels";
import { Button, Select, Textarea } from "@/ui/primitives";
import { useRun } from "@/ui/use-run";
import { addUpdate } from "./actions";
import styles from "./customers.module.css";

const TYPES = Object.entries(ACTIVITY) as [ActivityType, string][];

export function UpdateForm({ customerId, onSaved }: { customerId: string; onSaved?: () => void }) {
  const { run, busy, toast } = useRun();
  const [type, setType] = useState<ActivityType>("call");
  const form = useRef<HTMLFormElement>(null);
  return (
    <form
      ref={form}
      className={styles.update}
      onSubmit={(e) => {
        e.preventDefault();
        const body = String(new FormData(e.currentTarget).get("body"));
        run(
          () => addUpdate({ customerId, type, body }),
          () => {
            form.current?.reset();
            toast("التحديث اتسجّل");
            onSaved?.();
          },
        );
      }}
    >
      <Textarea
        name="body"
        aria-label="تفاصيل التحديث"
        placeholder="حصل إيه مع العميل؟"
        required
        maxLength={2000}
        rows={2}
      />
      <div className="between">
        <Select
          label="نوع التحديث"
          options={TYPES}
          value={type}
          onChange={(e) => setType(e.target.value as ActivityType)}
        />
        <Button type="submit" primary icon={Send} disabled={busy}>
          سجّل
        </Button>
      </div>
    </form>
  );
}
