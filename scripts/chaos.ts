/**
 * Chaos run against a running Paid Thread (default http://localhost:4620, mock Ziina).
 * Each order: the link button is pressed three times at once, then the customer pays or is declined, while the
 * network misbehaves: some payments lose every webhook, some get each webhook twice, some get an old status late.
 * Afterwards every order is compared with the mock's own record of the payment (the ground truth).
 *
 *   ZIINA_WEBHOOK_SECRET=... node --experimental-strip-types scripts/chaos.ts 200
 */
import { createHmac, randomInt } from "node:crypto";
import { writeFileSync } from "node:fs";

const BASE = process.env.BASE ?? "http://localhost:4620";
const N = Number(process.argv[2] ?? 100);
const SECRET = process.env.ZIINA_WEBHOOK_SECRET ?? "local-dev-webhook-secret";
const P = { lost: 0.3, duplicated: 0.2, late_old_status: 0.1, declined: 0.05 };
const PRODUCTS = ["date-cookies", "maamoul", "kunafa-cheesecake", "luqaimat", "saffron-milk-cake", "karak", "sourdough", "choc-cookies"];

let cookie = "";
async function call(path: string, body?: unknown, headers: Record<string, string> = {}) {
  const res = await fetch(BASE + path, {
    method: body === undefined ? "GET" : "POST",
    headers: { "content-type": "application/json", cookie, ...headers },
    body: body === undefined ? undefined : typeof body === "string" ? body : JSON.stringify(body),
  });
  const set = res.headers.get("set-cookie");
  if (set && !cookie) cookie = set.split(";")[0];
  return { status: res.status, data: await res.json().catch(() => null) };
}
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const roll = (p: number) => Math.random() < p;
const sign = (raw: string) => createHmac("sha256", SECRET).update(raw).digest("hex");

async function pool<T>(items: T[], size: number, fn: (t: T) => Promise<void>) {
  const queue = [...items];
  await Promise.all(Array.from({ length: size }, async () => {
    for (let t = queue.shift(); t !== undefined; t = queue.shift()) await fn(t);
  }));
}

interface Case { id: string; ref: string; intent?: string; lost: boolean; duplicated: boolean; late: boolean; declined: boolean; paidAt?: number; linkStatuses: number[] }

async function main() {
  await call("/api/state");
  await call("/api/reset", {});
  const cases: Case[] = [];
  const started = Date.now();

  await pool(Array.from({ length: N }, (_, i) => i), 8, async (i) => {
    const items = Array.from({ length: randomInt(1, 4) }, () => ({ product_id: PRODUCTS[randomInt(PRODUCTS.length)], qty: randomInt(1, 4) }));
    const { data } = await call("/api/orders", { customer_name: `Customer ${i + 1}`, items, delivery: roll(0.5) });
    const c: Case = { id: data.order.id, ref: data.order.ref, lost: roll(P.lost), duplicated: roll(P.duplicated), late: roll(P.late_old_status), declined: roll(P.declined), linkStatuses: [] };
    const clicks = await Promise.all([1, 2, 3].map(() => call(`/api/orders/${c.id}/link`, {})));
    c.linkStatuses = clicks.map((r) => r.status);
    const ok = clicks.find((r) => r.status === 200) ?? (await call(`/api/orders/${c.id}/link`, {}));
    c.intent = ok.data.order.payment_intent_id;
    await call(`/api/mock-ziina/_hosted/${c.intent}/network`, { drop: c.lost });
    await call(`/api/mock-ziina/_hosted/${c.intent}/pay`, { outcome: c.declined ? "decline" : "success" });
    c.paidAt = Date.now();
    cases.push(c);
  });

  // Network misbehaviour on top of the mock's normal deliveries, once the real ones have landed.
  await sleep(2500);
  const outcomes: Record<string, number> = {};
  for (const c of cases.filter((c) => !c.lost && (c.duplicated || c.late))) {
    const intent = (await call(`/api/mock-ziina/_hosted/${c.intent}`)).data;
    const sends = [];
    if (c.duplicated) sends.push(JSON.stringify({ event: "payment_intent.status.updated", data: intent }));
    if (c.late) sends.push(JSON.stringify({ event: "payment_intent.status.updated", data: { ...intent, status: "pending" } }));
    for (const raw of sends) {
      const r = await call("/api/webhooks/ziina", raw, { "x-hmac-signature": sign(raw), "x-ziina-mock-source-ip": "20.233.47.127" });
      outcomes[r.data?.outcome] = (outcomes[r.data?.outcome] ?? 0) + 1;
    }
  }

  // Let the reconciler catch up, the way an open console would.
  const deadline = Date.now() + 120_000;
  let settledAt = new Map<string, number>();
  while (Date.now() < deadline) {
    await call("/api/reconcile", {});
    const { data } = await call("/api/orders");
    settledAt = new Map(data.orders.filter((o: { status: string }) => o.status !== "awaiting_payment").map((o: { id: string }) => [o.id, settledAt.get(o.id) ?? Date.now()]));
    if (settledAt.size === cases.length) break;
    await sleep(2000);
  }

  const { data } = await call("/api/orders");
  const byId = new Map(data.orders.map((o: { id: string }) => [o.id, o]));
  let correct = 0, wrongPaid = 0, missedPaid = 0;
  const lostLatency: number[] = [];
  const viaReconciler = { lost: 0, notLost: 0 };
  for (const c of cases) {
    const truth = (await call(`/api/mock-ziina/_hosted/${c.intent}`)).data.status;
    const o = byId.get(c.id) as { status: string; paid_via: string; payment_status: string };
    const expected = truth === "completed" ? "paid" : truth === "failed" ? "failed" : "awaiting_payment";
    if (o.status === expected && o.payment_status === truth) correct++;
    else if (o.status === "paid") wrongPaid++;
    else if (expected === "paid") missedPaid++;
    if (o.paid_via === "reconciler") c.lost ? viaReconciler.lost++ : viaReconciler.notLost++;
    if (c.lost && settledAt.get(c.id)) lostLatency.push((settledAt.get(c.id)! - c.paidAt!) / 1000);
  }
  const state = (await call("/api/state")).data;
  const conflicts = cases.flatMap((c) => c.linkStatuses).filter((s) => s === 409).length;
  lostLatency.sort((a, b) => a - b);
  const result = {
    orders: N,
    seconds: Math.round((Date.now() - started) / 1000),
    injected: { lost_all_webhooks: cases.filter((c) => c.lost).length, duplicated: cases.filter((c) => c.duplicated && !c.lost).length, late_old_status: cases.filter((c) => c.late && !c.lost).length, declined: cases.filter((c) => c.declined).length },
    matches_ground_truth: correct,
    marked_paid_wrongly: wrongPaid,
    paid_but_missed: missedPaid,
    link_clicks: N * 3,
    link_clicks_refused_409: conflicts,
    paid_by_reconciler: viaReconciler,
    lost_webhook_settle_seconds: { p50: lostLatency[Math.floor(lostLatency.length / 2)] ?? null, max: lostLatency.at(-1) ?? null },
    injected_webhook_outcomes: outcomes,
    reconcile_after_seconds: state.settings.reconcileAfterSeconds,
  };
  console.log(JSON.stringify(result, null, 2));
  if (process.env.OUT) writeFileSync(process.env.OUT, JSON.stringify(result, null, 2) + "\n");
}

main();
