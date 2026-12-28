"use server";
import { refresh } from "next/cache";
import { z } from "zod";
import { action } from "@/server/action";

/** Loads the data of the open page again. Called through `useReload`. */
export const reloadPage = action(z.undefined(), async () => refresh());
