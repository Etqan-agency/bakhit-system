"use client";
import { useLinkStatus } from "next/link";

/** Inside a link: turns while its page is on the way, so a press on a slow connection is seen to have worked. */
export function Going() {
  const { pending } = useLinkStatus();
  return <i className="going" data-on={pending} aria-hidden />;
}
