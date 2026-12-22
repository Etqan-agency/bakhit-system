"use client";
import { useRouter } from "next/navigation";
import { useEffect, useRef } from "react";

/** Colleagues at work send hints in bursts; the page loads again at most this often. */
const REST = 1_200;

/**
 * Keeps the open page true while others work: one line to the server per visible tab, and whatever it says,
 * the page loads its data again. `at`: when the data on screen was loaded, by the clock of the server. What is being typed or dragged stays as it is.
 */
export function Live({ at }: { at: number }) {
  const router = useRouter();
  // The server compares it with its latest change, so nothing that happened without a line is missed.
  const loaded = useRef(at);
  loaded.current = at;
  useEffect(() => {
    let line: EventSource | null = null;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let last = 0;
    const reload = () => {
      if (timer) return;
      timer = setTimeout(
        () => {
          timer = undefined;
          last = Date.now();
          router.refresh();
        },
        Math.max(80, last + REST - Date.now()),
      );
    };
    const open = () => {
      line = new EventSource(`/api/live?since=${loaded.current}`);
      line.onmessage = reload;
    };
    // A hidden tab keeps no line open: browsers allow only a few per site. It catches up when it is back.
    const onVisibility = () => {
      if (document.hidden) {
        line?.close();
        line = null;
      } else if (!line) open();
    };
    if (!document.hidden) open();
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      clearTimeout(timer);
      line?.close();
    };
  }, [router]);
  return null;
}
