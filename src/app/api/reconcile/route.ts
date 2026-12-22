import { handle, json } from "@/server/http";
import { sweep } from "@/server/reconcile/sweep";

export const maxDuration = 60;

/** The sweep covers every sandbox, so callers get counts, not other visitors' orders. */
async function run() {
  const { checked, fixed, skipped } = await sweep();
  return { checked, fixed: fixed.length, skipped };
}

/** Open dashboards call this every few seconds; a cron can call GET with CRON_SECRET. The sweep throttles itself. */
export const POST = () => handle(run);

export async function GET(req: Request) {
  if (process.env.CRON_SECRET && req.headers.get("authorization") !== `Bearer ${process.env.CRON_SECRET}`) return json({ message: "Unauthorized" }, 401);
  return handle(run);
}
