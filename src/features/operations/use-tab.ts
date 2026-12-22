"use client";
import { useState } from "react";

/** Every list is already on the page, so changing the tab is instant. The address keeps up, for reloading and sharing. */
export function useTab<T extends string>(tabs: readonly T[], asked: string | undefined, first: T) {
  const [tab, setTab] = useState<T>(tabs.find((t) => t === asked) ?? first);
  const go = (next: T) => {
    setTab(next);
    window.history.replaceState(null, "", next === first ? location.pathname : `?tab=${next}`);
  };
  return [tab, go] as const;
}
