import type { useRouter } from "next/navigation";
import type { Landing } from "@/app/api/landing/route";

/** From the card into the app: the card turns into the rail of the page it opens. */
export async function enter(router: ReturnType<typeof useRouter>, leave: (sections: number) => Promise<void>) {
  const next: Landing = await fetch("/api/landing").then((r) => r.json());
  router.prefetch(next.path);
  await leave(next.sections);
  router.replace(next.path);
}
