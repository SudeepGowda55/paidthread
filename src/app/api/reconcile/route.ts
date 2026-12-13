import { handle, json } from "@/server/http";
import { sweep } from "@/server/reconcile/sweep";

export const maxDuration = 60;

/** Open dashboards call this every few seconds; a cron can call GET with CRON_SECRET. The sweep throttles itself. */
export const POST = () => handle(() => sweep());

export async function GET(req: Request) {
  if (process.env.CRON_SECRET && req.headers.get("authorization") !== `Bearer ${process.env.CRON_SECRET}`) return json({ message: "Unauthorized" }, 401);
  return handle(() => sweep());
}
