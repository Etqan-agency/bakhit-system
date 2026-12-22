import { randomUUID } from "node:crypto";
import { createReadStream } from "node:fs";
import { mkdir, unlink, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { Readable } from "node:stream";
import { env } from "./env";

/** Files on disk under random names. The only door to them is /api/files/[id], which checks permissions. */
const pathOf = (key: string) => join(/* turbopackIgnore: true */ resolve(env.STORAGE_DIR), key);

export async function store(content: Uint8Array): Promise<string> {
  const key = randomUUID();
  await mkdir(resolve(env.STORAGE_DIR), { recursive: true });
  await writeFile(pathOf(key), content, { flag: "wx" });
  return key;
}
export const discard = (key: string) => unlink(pathOf(key));
export const read = (key: string) => Readable.toWeb(createReadStream(pathOf(key))) as ReadableStream;
