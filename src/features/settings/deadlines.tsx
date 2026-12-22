"use client";
import type { DeadlineRules } from "@/lib/deadline-rules";
import { DEADLINE_KEYS, DEADLINES } from "@/lib/deadlines";
import { Button, Input } from "@/ui/primitives";
import { useRun } from "@/ui/use-run";
import { deadlines } from "./actions";
import styles from "./settings.module.css";

/** In the order of a week here. The number is the one JavaScript gives the day. */
const WEEK = [
  [6, "السبت"],
  [0, "الأحد"],
  [1, "الاتنين"],
  [2, "التلات"],
  [3, "الأربع"],
  [4, "الخميس"],
  [5, "الجمعة"],
] as const;

export function Deadlines({ rules }: { rules: DeadlineRules }) {
  const { run, busy, toast } = useRun();
  return (
    <form
      className="stack"
      aria-label="حدود الوقت"
      onSubmit={(e) => {
        e.preventDefault();
        const data = new FormData(e.currentTarget);
        const days = Object.fromEntries(DEADLINE_KEYS.map((k) => [k, Number(data.get(k))])) as DeadlineRules["days"];
        run(
          () => deadlines({ days, off: data.getAll("off").map(Number) }),
          () => toast("اتحفظت"),
        );
      }}
    >
      <div className="between">
        <span className="duo">
          <h2>حدود الوقت</h2>
          <small>
            بعد الحد يوصل تنبيه للموظف ومديره، وبعد ضعف الحد للمدير العام كمان. الأيام هنا أيام شغل، والصفر يعني من غير
            تنبيه.
          </small>
        </span>
        <Button type="submit" primary disabled={busy}>
          حفظ
        </Button>
      </div>
      <div className={styles.limits}>
        {DEADLINE_KEYS.map((k) => (
          <label key={k} htmlFor={`limit-${k}`}>
            <span className="duo">
              <strong>{DEADLINES[k].label}</strong>
              <small>{DEADLINES[k].note}</small>
            </span>
            <Input id={`limit-${k}`} name={k} type="number" min={0} max={60} required defaultValue={rules.days[k]} />
          </label>
        ))}
      </div>
      <fieldset className={styles.week}>
        <legend>أيام الإجازة الأسبوعية</legend>
        {WEEK.map(([day, name]) => (
          <label key={day}>
            <input type="checkbox" name="off" value={day} defaultChecked={rules.off.includes(day)} />
            {name}
          </label>
        ))}
      </fieldset>
    </form>
  );
}
