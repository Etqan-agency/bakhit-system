import { notFound } from "next/navigation";

/** Catches every unknown address, so "not found" appears inside the shell with its navigation. */
export default function UnknownPage() {
  notFound();
}
