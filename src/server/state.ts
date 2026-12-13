import { db } from "./db";
import { config } from "./config";
import { listOrders } from "./orders/service";
import { llmInfo } from "./parser/llm";

export async function workspaceState(workspaceId: string) {
  const pool = await db();
  const cfg = config();
  const [orders, messages, webhooks, lastRun, cursor] = await Promise.all([
    listOrders(pool, workspaceId),
    pool.query("select * from (select * from messages where workspace_id = $1 order by id desc limit 80) m order by id", [workspaceId]),
    pool.query(
      "select id, received_at, event, object_id, status, source_ip, ip_ok, sig_ok, outcome from webhook_events where workspace_id = $1 order by id desc limit 40",
      [workspaceId],
    ),
    pool.query("select started_at, checked, fixed from reconcile_runs order by id desc limit 1"),
    pool.query("select coalesce(max(id), 0) as id from events where workspace_id = $1", [workspaceId]),
  ]);
  return {
    orders,
    messages: messages.rows,
    webhooks: webhooks.rows,
    lastSweep: lastRun.rows[0] ?? null,
    cursor: String(cursor.rows[0].id),
    settings: {
      mode: cfg.mode,
      baseUrl: cfg.ziinaBaseUrl,
      webhookUrl: `${cfg.publicUrl}/api/webhooks/ziina`,
      secretConfigured: Boolean(process.env.ZIINA_WEBHOOK_SECRET),
      testMode: cfg.testMode,
      allowedIps: cfg.allowedIps,
      reconcileAfterSeconds: cfg.reconcileAfterSeconds,
      llm: llmInfo(),
    },
  };
}
