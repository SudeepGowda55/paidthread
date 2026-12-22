import { tx } from "../db";
import { config } from "../config";
import { emit } from "../events";
import { applyIntent, applyRefund } from "../orders/service";
import { ziina } from "../ziina/client";

export interface SweepResult {
  checked: number;
  fixed: { ref: string; from: string; to: string }[];
  skipped?: "recent";
}

const BATCH = 25;
const MIN_INTERVAL_SECONDS = 5;

/**
 * Ziina retries a webhook three times and then gives up, so a missed delivery would leave an order unpaid forever.
 * The sweep asks Ziina directly for every order that has waited longer than the threshold.
 * FOR UPDATE SKIP LOCKED lets several sweeps (tabs, instances, a cron) run at once without polling the same order twice.
 */
export async function sweep(): Promise<SweepResult> {
  const cfg = config();
  const due = await tx(async (c) => {
    const lock = await c.query("select pg_try_advisory_xact_lock(727275) as ok");
    if (!lock.rows[0].ok) return null;
    const last = await c.query("select extract(epoch from now() - max(started_at)) as age from reconcile_runs");
    if (last.rows[0]?.age !== null && Number(last.rows[0]?.age) < MIN_INTERVAL_SECONDS) return null;
    const r = await c.query(
      `select id, ref, payment_intent_id, payment_status from orders
        where status = 'awaiting_payment' and payment_intent_id is not null
          and updated_at < now() - make_interval(secs => $1)
        order by updated_at limit $2 for update skip locked`,
      [cfg.reconcileAfterSeconds, BATCH],
    );
    const refunds = await c.query(
      `select id from refunds where status in ('requested','pending') and updated_at < now() - make_interval(secs => $1) limit $2 for update skip locked`,
      [cfg.reconcileAfterSeconds, BATCH],
    );
    // Stamp the run now so concurrent callers back off, then release the locks before calling Ziina.
    const run = await c.query("insert into reconcile_runs (checked, fixed) values ($1, 0) returning id", [(r.rowCount ?? 0) + (refunds.rowCount ?? 0)]);
    return { runId: run.rows[0].id as string, orders: r.rows, refunds: refunds.rows };
  });
  if (!due) return { checked: 0, fixed: [], skipped: "recent" };

  const client = ziina();
  const fixed: SweepResult["fixed"] = [];
  for (const o of due.orders) {
    try {
      const intent = await client.getPaymentIntent(o.payment_intent_id);
      await tx(async (c) => {
        const res = await applyIntent(c, intent, "reconciler");
        if (res.transition === "apply") fixed.push({ ref: o.ref, from: o.payment_status, to: intent.status });
        else await c.query("update orders set updated_at = now() where id = $1", [o.id]);
      });
    } catch {
      // Leave it for the next sweep.
    }
  }
  for (const r of due.refunds) {
    try {
      const dto = await client.getRefund(r.id);
      await tx(async (c) => {
        await applyRefund(c, dto);
        await c.query("update refunds set updated_at = now() where id = $1", [r.id]);
      });
    } catch {
      // Leave it for the next sweep.
    }
  }

  await tx(async (c) => {
    await c.query(
      "update reconcile_runs set fixed = $1, details = $2 where id = $3",
      [fixed.length, JSON.stringify(fixed), due.runId],
    );
    if (fixed.length) {
      const ws = await c.query("select distinct workspace_id from orders where ref = any($1)", [fixed.map((f) => f.ref)]);
      for (const w of ws.rows) await emit(c, w.workspace_id, "reconcile.run", { fixed: fixed.length });
    }
  });
  return { checked: due.orders.length + due.refunds.length, fixed };
}
