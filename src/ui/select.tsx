"use client";
import { ChevronDown } from "lucide-react";
import { type ComponentProps, useState } from "react";

type Option = readonly [value: string, label: string];
type Props = ComponentProps<"select"> & { options: readonly Option[]; label: string };

/**
 * What somebody chose stays chosen when a live update takes it off the list, a plan that was switched off for example.
 * The browser would go to the first line by itself, and that would be saved without anybody noticing.
 */
export function Select({ options, label, onChange, ...rest }: Props) {
  const [chosen, setChosen] = useState(() => {
    const first = String(rest.value ?? rest.defaultValue ?? options[0]?.[0] ?? "");
    const at = options.findIndex(([value]) => value === first);
    const option = options[at];
    return option ? { option, at } : null;
  });
  const gone =
    chosen &&
    !options.some(([value]) => value === chosen.option[0]) &&
    // Another part of the page may have changed it since.
    (rest.value === undefined || String(rest.value) === chosen.option[0]);
  const [value, text] = chosen?.option ?? [];
  // In its old place: an option that moves loses the choice.
  const shown = gone ? options.toSpliced(chosen.at, 0, [value ?? "", `مش متاح: ${text}`]) : options;
  return (
    <span className="input select">
      <select
        aria-label={label}
        {...rest}
        onChange={(e) => {
          const at = e.target.selectedIndex;
          const option = shown[at];
          // Not the line it was kept in: its words already say that it is gone.
          if (option && !(gone && option[0] === value)) setChosen({ option, at });
          onChange?.(e);
        }}
      >
        {shown.map(([value, text]) => (
          <option key={value} value={value}>
            {text}
          </option>
        ))}
      </select>
      <ChevronDown size={14} />
    </span>
  );
}
