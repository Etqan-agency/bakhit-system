"use client";
import { useEffect, useRef } from "react";
import { useReload } from "./use-reload";

/** Colleagues at work send hints in bursts; the page loads again at most this often. */
const REST = 1_200;
/** How long to wait before asking again after the server refused a line or the data, at first and at most */
const RETRY = 2_000;
const RETRY_AT_MOST = 15_000;

/**
 * Keeps the open page true while others work: one line to the server per visible tab, and whatever it says,
 * the page loads its data again. `at`: when the data on screen was loaded, by the clock of the server. What is being typed or dragged stays as it is.
 */
export function Live({ at }: { at: number }) {
  const load = useReload();
  // The server compares it with its latest change, so nothing that happened without a line is missed.
  const loaded = useRef(at);
  loaded.current = at;
  useEffect(() => {
    let line: EventSource | null = null;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let again: ReturnType<typeof setTimeout> | undefined;
    let refused = 0;
    let failed = 0;
    let last = 0;
    let gone = false;
    const reload = () => {
      if (timer) return;
      timer = setTimeout(
        async () => {
          timer = undefined;
          if (!navigator.onLine) return window.addEventListener("online", reload, { once: true });
          last = Date.now();
          const worked = await load();
          if (worked) failed = 0;
          else if (!gone) {
            last = Date.now() + Math.min(RETRY * 2 ** failed++, RETRY_AT_MOST) - REST;
            reload();
          }
        },
        Math.max(80, last + REST - Date.now()),
      );
    };
    const open = () => {
      line = new EventSource(`/api/live?since=${loaded.current}`);
      line.onmessage = reload;
      line.onopen = () => {
        refused = 0;
      };
      // The browser comes back by itself after a line that broke, but gives up for good on an answer that is an error.
      line.onerror = () => {
        if (line?.readyState !== EventSource.CLOSED) return;
        line = null;
        clearTimeout(again);
        again = setTimeout(() => !line && !document.hidden && open(), Math.min(RETRY * 2 ** refused++, RETRY_AT_MOST));
      };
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
      gone = true;
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("online", reload);
      clearTimeout(timer);
      clearTimeout(again);
      line?.close();
    };
  }, [load]);
  return null;
}
