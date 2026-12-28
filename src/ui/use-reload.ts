"use client";
import { unstable_isUnrecognizedActionError as fromOlderVersion, useRouter } from "next/navigation";
import { useCallback } from "react";
import { reloadPage } from "./reload";

/**
 * Loads the data of the open page again, and says whether that worked. `router.refresh()` leaves the page when the
 * server does not answer, during an update for example: the browser shows its own error page and what was half written
 * is gone. A server action only fails.
 */
export function useReload() {
  const router = useRouter();
  return useCallback(async () => {
    try {
      const { ok } = await reloadPage(undefined);
      // Signed out meanwhile: the server sends them to the sign-in page.
      if (!ok) router.refresh();
      return true;
    } catch (error) {
      if (!fromOlderVersion(error)) return false;
      // The server is there and newer than this page, which loads again as a whole.
      router.refresh();
      return true;
    }
  }, [router]);
}
