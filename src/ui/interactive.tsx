"use client";
import clsx from "clsx";
import { Check } from "lucide-react";
import { animate, motion } from "motion/react";
import { type KeyboardEvent, type ReactNode, useEffect, useId, useRef, useState } from "react";
import { ease, prefersStill, rise, spring, stagger } from "./motion";

export const Page = ({ children }: { children: ReactNode }) => (
  <motion.div className="page" initial="hidden" animate="show" variants={stagger}>
    {children}
  </motion.div>
);

/** A direct child of Page: rises into place in turn */
export const Block = ({ className, children }: { className?: string; children: ReactNode }) => (
  <motion.div className={className} variants={rise}>
    {children}
  </motion.div>
);

export const PageHead = ({ title, note, children }: { title: string; note?: string; children?: ReactNode }) => (
  <Block className="head">
    <div>
      <h1>{title}</h1>
      {note && <p>{note}</p>}
    </div>
    {children && <div className="tools">{children}</div>}
  </Block>
);

export const Switch = ({
  checked,
  onChange,
  label,
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
  label: string;
}) => (
  <button
    type="button"
    role="switch"
    className="switch"
    aria-checked={checked}
    aria-label={label}
    onClick={() => onChange(!checked)}
  >
    <motion.i layout transition={spring} />
  </button>
);

type KeysProps<T extends string> = {
  value: T;
  onChange: (value: T) => void;
  options: readonly (readonly [value: T, label: string, count?: number])[];
  label: string;
};
export const Keys = <T extends string>({ value, onChange, options, label }: KeysProps<T>) => (
  // biome-ignore lint/a11y/useSemanticElements: a fieldset cannot be laid out as an inline segmented control
  <div className="keys" role="group" aria-label={label}>
    {options.map(([key, text, count]) => (
      <button key={key} type="button" aria-pressed={key === value} onClick={() => onChange(key)}>
        {text}
        {count !== undefined && <small className="num">{count}</small>}
      </button>
    ))}
  </div>
);

export const Ticks = ({
  items,
  onToggle,
}: {
  items: { id: string; label: string; done: boolean }[];
  onToggle: (id: string) => void;
}) => (
  <ul className="ticks">
    {items.map((item) => (
      <li key={item.id}>
        {/* biome-ignore lint/a11y/useSemanticElements: styled as in the design system */}
        <button type="button" role="checkbox" aria-checked={item.done} onClick={() => onToggle(item.id)}>
          <i>
            <Check size={12} strokeWidth={3.5} />
          </i>
          <span>{item.label}</span>
        </button>
      </li>
    ))}
  </ul>
);

const whole = (n: number) => Math.round(n).toLocaleString("en-US");
export function CountUp({ value, format = whole }: { value: number; format?: (n: number) => string }) {
  const ref = useRef<HTMLSpanElement>(null);
  const shown = useRef(0);
  const print = useRef(format);
  print.current = format;
  useEffect(() => {
    const run = animate(shown.current, value, {
      duration: prefersStill() ? 0 : 0.8,
      ease,
      onUpdate: (v) => {
        shown.current = v;
        if (ref.current) ref.current.textContent = print.current(v);
      },
    });
    return () => run.stop();
  }, [value]);
  return (
    <span ref={ref} className="num" dir="ltr">
      {format(value)}
    </span>
  );
}

const RADIUS = 96;
const AROUND = 2 * Math.PI * RADIUS;
export function Dial({ value, note }: { value: number; note: string }) {
  const gradient = useId();
  return (
    <div className="dial">
      <svg viewBox="0 0 220 220" aria-hidden>
        <defs>
          <linearGradient id={gradient} x1="0" y1="0" x2="1" y2="1">
            <stop stopColor="#1AC8FF" />
            <stop offset="0.45" stopColor="#126BF9" />
            <stop offset="1" stopColor="#042699" />
          </linearGradient>
        </defs>
        <circle className="track" cx="110" cy="110" r={RADIUS} />
        <motion.circle
          className="arc"
          cx="110"
          cy="110"
          r={RADIUS}
          stroke={`url(#${gradient})`}
          strokeDasharray={AROUND}
          initial={{ strokeDashoffset: AROUND }}
          animate={{ strokeDashoffset: AROUND * (1 - value / 100) }}
          transition={{ duration: 1, ease, delay: 0.15 }}
        />
      </svg>
      <div className="core">
        <b>
          <CountUp value={value} />
        </b>
        <small>{note}</small>
      </div>
    </div>
  );
}

/** Axis labels: 12.5 must not be shown as 13 */
const compact = (n: number) =>
  n >= 1e6
    ? `${(n / 1e6).toFixed(2)}M`
    : n >= 1e4
      ? `${(n / 1e3).toFixed(1)}K`
      : n.toLocaleString("en-US", { maximumFractionDigits: 1 });
export type BarPoint = { label: string; value: number; before?: number };

export function Bars({ points, label }: { points: BarPoint[]; label: string }) {
  const [on, setOn] = useState<number | null>(null);
  const peak = Math.max(1, ...points.flatMap((p) => [p.value, p.before ?? 0]));
  const unit = 10 ** Math.floor(Math.log10(peak));
  const top = ([1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10].find((s) => s * unit >= peak) ?? 10) * unit;
  const every = points.length > 16 ? 5 : points.length > 8 ? 3 : 1;
  const height = (v: number) => `${(v / top) * 100}%`;
  const current = on === null ? undefined : points[on];
  return (
    <div
      className="capsules well"
      dir="ltr"
      role="img"
      // biome-ignore lint/a11y/noNoninteractiveTabindex: see above
      tabIndex={0}
      aria-label={`${label}. استخدم الأسهم لقراءة كل عمود.`}
      onKeyDown={(e) => {
        const move = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
        if (!move) return;
        e.preventDefault();
        setOn((i) => Math.min(points.length - 1, Math.max(0, (i ?? points.length) + move)));
      }}
      onBlur={() => setOn(null)}
      onPointerLeave={() => setOn(null)}
    >
      <div className="grid">
        {[1, 0.5, 0].map((line) => (
          <span key={line} style={{ bottom: `${line * 100}%` }}>
            <small className="num">{compact(top * line)}</small>
          </span>
        ))}
      </div>
      <div className="bars" style={{ "--n": points.length }}>
        {points.map((p, i) => (
          <div key={p.label} className="col" data-on={on === i} onPointerEnter={() => setOn(i)}>
            {p.before !== undefined && (
              <motion.i
                className="was"
                initial={{ height: 0 }}
                animate={{ height: height(p.before) }}
                transition={{ duration: 0.5 }}
              />
            )}
            <motion.i
              initial={{ height: 0 }}
              animate={{ height: height(p.value) }}
              transition={{ type: "spring", stiffness: 130, damping: 17, delay: 0.1 + i * (0.4 / points.length) }}
            />
          </div>
        ))}
      </div>
      <div className={clsx("days", every === 1 && "all")} style={{ "--n": points.length }}>
        {points.map((p, i) => (
          <small key={p.label} dir="auto">
            {(points.length - 1 - i) % every === 0 ? p.label : ""}
          </small>
        ))}
      </div>
      {current && on !== null && (
        <div className="tip" dir="auto" style={on > points.length / 2 ? { left: 70 } : { right: 18 }}>
          <b className="num">{whole(current.value)}</b>
          <small>{current.label}</small>
          {current.before !== undefined && (
            <small>
              قبلها: <span className="num">{whole(current.before)}</span>
            </small>
          )}
        </div>
      )}
    </div>
  );
}

/** Sliding tabs, the same moving pill as the side navigation */
export function Tabs<T extends string>({ value, onChange, options, label }: KeysProps<T>) {
  const pill = useId();
  const move = (e: KeyboardEvent<HTMLDivElement>) => {
    const tabs = [...e.currentTarget.querySelectorAll<HTMLElement>("[role=tab]")];
    const at = tabs.indexOf(document.activeElement as HTMLElement);
    // The tabs run from right to left, so the left arrow is the next one.
    const to = { ArrowLeft: at + 1, ArrowRight: at - 1, Home: 0, End: tabs.length - 1 }[e.key];
    // With another key held it is the browser's: Alt and an arrow go back a page.
    if (at < 0 || to === undefined || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
    e.preventDefault();
    const next = (to + tabs.length) % tabs.length;
    tabs[next]?.focus();
    const option = options[next];
    if (option) onChange(option[0]);
  };
  return (
    <div className="tabs" role="tablist" aria-label={label} onKeyDown={move}>
      {options.map(([key, text, count]) => (
        <button key={key} type="button" role="tab" aria-selected={key === value} onClick={() => onChange(key)}>
          {key === value && <motion.span className="pill" layoutId={pill} transition={spring} />}
          <span>{text}</span>
          {count !== undefined && <small className={clsx("num")}>{count}</small>}
        </button>
      ))}
    </div>
  );
}
