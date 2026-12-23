"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { pause, prefersStill } from "@/ui/motion";
import { useToast } from "@/ui/overlays";
import { authClient } from "./client";

/** How long the shell takes to pack up, until only the empty rail is left. */
const PACKING = 440;

/**
 * Signing in backwards: while `leaving` the shell packs up, then the sign-in page takes over the empty rail and folds
 * it back into the card. `sections`: how long that rail is.
 */
export function useSignOut(sections: number) {
  const router = useRouter();
  const toast = useToast();
  const [leaving, setLeaving] = useState(false);

  const signOut = async () => {
    if (leaving) return;
    // Without motion there is nothing to pack up: the page simply changes.
    const moving = !prefersStill();
    setLeaving(moving);
    const packed = moving ? pause(PACKING) : undefined;
    const failed = await authClient.signOut().then(
      ({ error }) => error,
      () => true,
    );
    if (failed) {
      setLeaving(false);
      toast("ما قدرناش نسجّل خروجك. اتأكد من النت وجرّب تاني.", { bad: true });
      return;
    }
    const path = `/login?back=${sections}`;
    router.prefetch(path);
    await packed;
    router.replace(path);
    // Whoever signs in next must not be shown pages kept from this visit.
    router.refresh();
  };

  return { leaving, signOut };
}
