import clsx from "clsx";
import { ArrowDown, ArrowUp, Check, ChevronDown, Inbox, type LucideIcon, Search } from "lucide-react";
import type { ComponentProps, ReactNode } from "react";

export type Tone = "good" | "info" | "warn" | "bad";

type ButtonProps = ComponentProps<"button"> & { icon?: LucideIcon; primary?: boolean; wide?: boolean };
export const Button = ({ icon: Icon, primary, wide, className, children, type = "button", ...rest }: ButtonProps) => (
  <button type={type} className={clsx("btn", primary && "primary", wide && "wide", className)} {...rest}>
    {Icon && <Icon size={15} />}
    {children}
  </button>
);

export const IconButton = ({
  icon: Icon,
  label,
  className,
  ...rest
}: Omit<ComponentProps<"button">, "children"> & { icon: LucideIcon; label: string }) => (
  <button type="button" className={clsx("btn icon", className)} aria-label={label} title={label} {...rest}>
    <Icon size={15} />
  </button>
);

export const Pit = ({ icon: Icon }: { icon: LucideIcon }) => (
  <span className="pit">
    <Icon size={15} />
  </span>
);

export const Field = ({ label, error, children }: { label: string; error?: string; children: ReactNode }) => (
  // biome-ignore lint/a11y/noLabelWithoutControl: the control is always passed as children
  <label className="field">
    <span>{label}</span>
    {children}
    {error && <small className="field-error">{error}</small>}
  </label>
);

export const Input = ({ after, ...rest }: ComponentProps<"input"> & { after?: ReactNode }) => (
  <span className="input">
    <input {...rest} />
    {after}
  </span>
);

export const Textarea = (props: ComponentProps<"textarea">) => (
  <span className="input area-input">
    <textarea rows={3} {...props} />
  </span>
);

export const SearchInput = ({ placeholder, ...rest }: ComponentProps<"input"> & { placeholder: string }) => (
  <label className="input">
    <Search size={15} />
    <input type="search" placeholder={placeholder} aria-label={placeholder} {...rest} />
  </label>
);

export const Select = ({
  options,
  label,
  ...rest
}: ComponentProps<"select"> & { options: readonly (readonly [value: string, label: string])[]; label: string }) => (
  <span className="input select">
    <select aria-label={label} {...rest}>
      {options.map(([value, text]) => (
        <option key={value} value={value}>
          {text}
        </option>
      ))}
    </select>
    <ChevronDown size={14} />
  </span>
);

export const Chip = ({ tone, children }: { tone?: Tone; children: ReactNode }) => (
  <span className={clsx("chip", tone)}>{children}</span>
);

export const Delta = ({ value, unit = "%" }: { value: number; unit?: string }) => {
  const Arrow = value >= 0 ? ArrowUp : ArrowDown;
  return (
    <span className={clsx("delta num", value >= 0 ? "good" : "bad")} dir="ltr">
      <Arrow size={11} strokeWidth={3} />
      {Math.abs(value).toFixed(1)}
      {unit}
    </span>
  );
};

// "ال" is skipped, or most Egyptian surnames would share one initial.
const initials = (name: string) =>
  name
    .split(" ")
    .map((w) => w.replace(/^ال(?=..)/, "")[0])
    .slice(0, 2)
    .join(" ");
export const Avatar = ({ name }: { name: string }) => (
  <span className="avatar" aria-hidden>
    {initials(name)}
  </span>
);

export const Rank = ({ top, children }: { top?: boolean; children: ReactNode }) => (
  <span className={clsx("rank num", top && "top")}>{children}</span>
);

export const Fact = ({ label, children }: { label: string; children: ReactNode }) => (
  <div className="fact">
    <small>{label}</small>
    <strong>{children}</strong>
  </div>
);

export const Progress = ({ value, label }: { value: number; label: string }) => (
  <div
    className="bar"
    role="progressbar"
    aria-valuenow={value}
    aria-valuemin={0}
    aria-valuemax={100}
    aria-label={label}
  >
    <i style={{ width: `${value}%` }} />
  </div>
);

/** `at` is the current step; past the end means everything is done. */
export const StageProgress = ({ steps, at }: { steps: string[]; at: number }) => (
  <ol className="stages">
    {steps.map((step, i) => (
      <li
        key={step}
        data-state={i < at ? "done" : i === at ? "now" : "next"}
        aria-current={i === at ? "step" : undefined}
      >
        <i>{i < at ? <Check size={13} strokeWidth={3.5} /> : <span className="num">{i + 1}</span>}</i>
        {step}
      </li>
    ))}
  </ol>
);

export const Setting = ({ title, note, children }: { title: string; note?: string; children: ReactNode }) => (
  <div className="setting">
    <span>
      <strong>{title}</strong>
      {note && <small>{note}</small>}
    </span>
    {children}
  </div>
);

export const EmptyState = ({
  icon: Icon = Inbox,
  title,
  children,
}: {
  icon?: LucideIcon;
  title: string;
  children?: ReactNode;
}) => (
  <div className="empty-state">
    <span className="pit">
      <Icon size={20} />
    </span>
    <h2>{title}</h2>
    {children && <p className="muted">{children}</p>}
  </div>
);

export const Skeleton = ({ height = 16, width = "100%" }: { height?: number; width?: number | string }) => (
  <span className="skeleton" style={{ height, width }} />
);

/** The last column of a table, over the buttons. Nothing to see there, but a screen reader names the column. */
export const ActionsHead = () => (
  <th>
    <span className="sr-only">إجراءات</span>
  </th>
);
