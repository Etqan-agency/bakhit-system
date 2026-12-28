import type { Metadata } from "next";
import { notFound } from "next/navigation";

export const metadata: Metadata = { title: "صفحة مش موجودة" };

/** Catches every unknown address, so "not found" appears inside the shell with its navigation. */
export default function UnknownPage() {
  notFound();
}
