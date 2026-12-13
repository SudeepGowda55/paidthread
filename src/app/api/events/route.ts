import { db } from "@/server/db";
import { currentWorkspace, handle } from "@/server/http";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const STREAM_SECONDS = 25;
const POLL_MS = 700;

/**
 * Server-sent events tailing the outbox table for this workspace. Each stream lives ~25 s and the browser's
 * EventSource reconnects with Last-Event-ID, so no event is lost between streams or across serverless instances.
 */
export async function GET(req: Request) {
  let ws: string;
  try {
    ws = await currentWorkspace();
  } catch {
    return handle(async () => currentWorkspace());
  }
  const url = new URL(req.url);
  let cursor = Number(req.headers.get("last-event-id") ?? url.searchParams.get("after") ?? 0) || 0;
  const pool = await db();
  const encoder = new TextEncoder();

  const stream = new ReadableStream({
    async start(controller) {
      const send = (s: string) => controller.enqueue(encoder.encode(s));
      send(`retry: 1000\n\n`);
      const until = Date.now() + STREAM_SECONDS * 1000;
      let lastBeat = Date.now();
      try {
        while (Date.now() < until && !req.signal.aborted) {
          const r = await pool.query("select id, type, payload from events where workspace_id = $1 and id > $2 order by id limit 100", [ws, cursor]);
          for (const e of r.rows) {
            cursor = Number(e.id);
            send(`id: ${e.id}\nevent: ${e.type}\ndata: ${JSON.stringify(e.payload)}\n\n`);
          }
          if (Date.now() - lastBeat > 10_000) {
            send(`: keep-alive\n\n`);
            lastBeat = Date.now();
          }
          await new Promise((r) => setTimeout(r, POLL_MS));
        }
      } finally {
        controller.close();
      }
    },
  });
  return new Response(stream, {
    headers: { "content-type": "text/event-stream", "cache-control": "no-store, no-transform", connection: "keep-alive", "x-accel-buffering": "no" },
  });
}
