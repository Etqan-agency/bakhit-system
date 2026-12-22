import { currentUser } from "@/server/auth/session";
import { readersOf } from "@/server/domain/chat";
import { subscribe } from "@/server/live";

export const dynamic = "force-dynamic";

const BEAT = 25_000;
/** The browser connects again by itself, and that checks the session again. */
const LASTS = 10 * 60_000;

/** One open line per browser. It only ever says which kind of thing changed. */
export async function GET(request: Request) {
  const actor = await currentUser();
  if (actor?.status !== "active") return new Response(null, { status: 401 });
  const since = Number(new URL(request.url).searchParams.get("since")) || 0;
  const text = new TextEncoder();
  let stop = () => {};
  const stream = new ReadableStream({
    start(controller) {
      const write = (line: string) => {
        try {
          controller.enqueue(text.encode(line));
        } catch {
          stop();
        }
      };
      write("retry: 2000\n\n");
      const leave = subscribe({ actor, tell: (kind) => write(`data: ${kind}\n\n`) }, readersOf, since);
      const beat = setInterval(() => write(": still here\n\n"), BEAT);
      const end = setTimeout(() => {
        stop();
        controller.close();
      }, LASTS);
      stop = () => {
        leave();
        clearInterval(beat);
        clearTimeout(end);
      };
      request.signal.addEventListener("abort", () => stop());
    },
    cancel: () => stop(),
  });
  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      "X-Accel-Buffering": "no",
    },
  });
}
