import { db } from "@/server/db";
import { currentWorkspace, handle } from "@/server/http";

export const dynamic = "force-dynamic";

/** Reconciliation view: counts by outcome, the full webhook log, and what the (mock) Ziina side tried to deliver. */
export const GET = () =>
  handle(async () => {
    const ws = await currentWorkspace();
    const pool = await db();
    const [counts, webhooks, deliveries, outcomes] = await Promise.all([
      pool.query(
        `select count(*) filter (where status in ('paid','refund_pending','refunded') and paid_via = 'webhook')::int as paid_webhook,
                count(*) filter (where status in ('paid','refund_pending','refunded') and paid_via = 'reconciler')::int as paid_reconciler,
                count(*) filter (where status = 'awaiting_payment')::int as awaiting,
                count(*) filter (where status in ('failed','expired'))::int as failed,
                count(*) filter (where status = 'refunded')::int as refunded,
                count(*) filter (where status = 'draft')::int as drafts,
                coalesce(sum(amount_fils) filter (where status = 'paid'), 0)::int as collected_fils
           from orders where workspace_id = $1`,
        [ws],
      ),
      pool.query(
        `select w.id, w.received_at, w.event, w.object_id, w.status, w.source_ip, w.ip_ok, w.sig_ok, w.outcome, o.ref
           from webhook_events w left join orders o on o.payment_intent_id = w.object_id
          where w.workspace_id = $1 order by w.id desc limit 150`,
        [ws],
      ),
      pool.query(
        `select d.object_id, o.ref, d.status, d.attempt, d.outcome, d.http_status, d.created_at
           from ziina_mock.deliveries d join orders o on o.payment_intent_id = d.object_id::text
          where o.workspace_id = $1 order by d.id desc limit 150`,
        [ws],
      ),
      pool.query("select outcome, count(*)::int as n from webhook_events where workspace_id = $1 group by outcome", [ws]),
    ]);
    return {
      counts: counts.rows[0],
      outcomes: Object.fromEntries(outcomes.rows.map((r) => [r.outcome, r.n])),
      webhooks: webhooks.rows,
      deliveries: deliveries.rows,
    };
  });
