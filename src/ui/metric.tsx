import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import { CountUp } from "./interactive";
import { Pit } from "./primitives";

// Not a client component: server pages pass icons, and a component cannot cross that boundary as a prop.
type MetricProps = {
  icon: LucideIcon;
  label: string;
  value: number;
  note: string;
  /** e.g. "%" */
  suffix?: string;
  pressed?: boolean;
  onPress?: () => void;
  aside?: ReactNode;
};
export function Metric({ icon, label, value, note, suffix, pressed, onPress, aside }: MetricProps) {
  const body = (
    <>
      <span className="between">
        <span className="row">
          <Pit icon={icon} />
          {label}
        </span>
        {aside}
      </span>
      <b className={suffix && "ltr"}>
        <CountUp value={value} />
        {suffix}
      </b>
      <small>{note}</small>
    </>
  );
  return onPress ? (
    <button type="button" className="metric" aria-pressed={pressed} onClick={onPress}>
      {body}
    </button>
  ) : (
    <div className="metric">{body}</div>
  );
}
