import { randomUUID, randomInt } from "node:crypto";
import { tx, type Db } from "../db";
import { emit } from "../events";
import { config } from "../config";
import { ziina, ZiinaError } from "../ziina/client";
import type { PaymentIntentDto, PaymentIntentStatus, RefundDto } from "../ziina/types";
import { formatAed, MIN_AMOUNT_FILS, priceOrder, type LineItem, type Priced } from "../lib/money";
import { catalogue, MERCHANT_NAME } from "../workspace";
import { orderStatusFor, paymentTransition, refundTransition, type OrderStatus, type Transition } from "./state";

export interface Order {
  id: string;
  workspace_id: string;
  ref: string;
  customer_name: string;
  items: LineItem[];
  notes: string | null;
  delivery_fils: number;
  amount_fils: number;
  status: OrderStatus;
  link_state: "none" | "creating" | "created" | "unknown";
  payment_intent_id: string | null;
  payment_status: PaymentIntentStatus | null;
  redirect_url: string | null;
  paid_via: "webhook" | "reconciler" | null;
  paid_at: string | null;
  card_brand: string | null;
  card_last_four: string | null;
  refund_status: string | null;
  created_at: string;
  updated_at: string;
}

export class HttpError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

const ORDER_COLUMNS = `o.*, (select r.status from refunds r where r.order_id = o.id) as refund_status`;

export async function getOrder(c: Db, workspaceId: string, id: string): Promise<Order | null> {
  const r = await c.query(`select ${ORDER_COLUMNS} from orders o where o.id = $1 and o.workspace_id = $2`, [id, workspaceId]);
  return r.rows[0] ?? null;
}

export async function listOrders(c: Db, workspaceId: string, limit = 100): Promise<Order[]> {
  const r = await c.query(`select ${ORDER_COLUMNS} from orders o where o.workspace_id = $1 order by o.created_at desc limit $2`, [workspaceId, limit]);
  return r.rows;
}

async function reload(c: Db, id: string): Promise<Order> {
  const r = await c.query(`select ${ORDER_COLUMNS} from orders o where o.id = $1`, [id]);
  return r.rows[0];
}

export async function addMessage(c: Db, workspaceId: string, author: "customer" | "merchant" | "assistant" | "system", body: string, orderId?: string, meta?: unknown) {
  const r = await c.query(
    "insert into messages (workspace_id, author, body, order_id, meta) values ($1,$2,$3,$4,$5) returning *",
    [workspaceId, author, body, orderId ?? null, meta === undefined ? null : JSON.stringify(meta)],
  );
  await emit(c, workspaceId, "message.created", r.rows[0]);
  return r.rows[0];
}

const REF_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const newRef = () => `PT-${Array.from({ length: 5 }, () => REF_ALPHABET[randomInt(REF_ALPHABET.length)]).join("")}`;

export interface DraftInput {
  customer_name: string;
  items: { product_id: string; qty: number }[];
  notes?: string | null;
  delivery: boolean;
}

async function priceDraft(c: Db, workspaceId: string, input: DraftInput): Promise<Priced> {
  const menu = await catalogue(c, workspaceId);
  let priced: Priced;
  try {
    priced = priceOrder(menu, input.items, input.delivery);
  } catch (err) {
    throw new HttpError(422, (err as Error).message);
  }
  if (priced.amount_fils < MIN_AMOUNT_FILS) throw new HttpError(422, "Ziina's minimum payment is AED 2.00");
  return priced;
}

export async function createDraft(workspaceId: string, input: DraftInput): Promise<Order> {
  return tx(async (c) => {
    const priced = await priceDraft(c, workspaceId, input);
    const id = randomUUID();
    await c.query(
      `insert into orders (id, workspace_id, ref, customer_name, items, notes, delivery_fils, amount_fils)
       values ($1,$2,$3,$4,$5,$6,$7,$8)`,
      [id, workspaceId, newRef(), input.customer_name.slice(0, 80), JSON.stringify(priced.items), input.notes ?? null, priced.delivery_fils, priced.amount_fils],
    );
    const order = await reload(c, id);
    await emit(c, workspaceId, "order.created", order);
    return order;
  });
}

const lineKey = (items: LineItem[]) => items.map((i) => `${i.product_id}:${i.qty}`).sort().join();

/** Apply a customer's correction to a draft. Returns null when nothing changes or a link was already requested. */
export async function updateDraft(workspaceId: string, orderId: string, input: DraftInput): Promise<Order | null> {
  return tx(async (c) => {
    const r = await c.query("select * from orders where id = $1 and workspace_id = $2 and status = 'draft' and link_state = 'none' for update", [orderId, workspaceId]);
    const o = r.rows[0] as Order | undefined;
    if (!o) return null;
    const priced = await priceDraft(c, workspaceId, input);
    const name = input.customer_name.slice(0, 80);
    const notes = input.notes ?? null;
    if (lineKey(o.items) === lineKey(priced.items) && o.delivery_fils === priced.delivery_fils && o.customer_name === name && o.notes === notes) return null;
    await c.query(
      "update orders set customer_name = $2, items = $3, notes = $4, delivery_fils = $5, amount_fils = $6, updated_at = now() where id = $1",
      [orderId, name, JSON.stringify(priced.items), notes, priced.delivery_fils, priced.amount_fils],
    );
    const order = await reload(c, orderId);
    await emit(c, workspaceId, "order.updated", order);
    return order;
  });
}

const LINK_LOCK_SECONDS = 30;

const webhookState = globalThis as unknown as { __ptWebhook?: Promise<void> };

/** Point Ziina's webhook at this deployment once per process. Ziina keeps one URL per account; setting it again overwrites. */
export function ensureWebhookRegistered(): Promise<void> {
  if (process.env.ZIINA_REGISTER_WEBHOOK === "false") return Promise.resolve();
  const cfg = config();
  webhookState.__ptWebhook ??= ziina()
    .setWebhook(`${cfg.publicUrl}/api/webhooks/ziina`, cfg.webhookSecret)
    .then(() => undefined)
    .catch((err) => {
      webhookState.__ptWebhook = undefined;
      throw err;
    });
  return webhookState.__ptWebhook;
}

/**
 * One payment intent per order. Ziina's create call takes no idempotency key, so the order row is the lock:
 * the first caller marks it "creating", later callers get the stored link back, and a call that times out
 * leaves the order "unknown" instead of silently creating a second intent.
 */
export async function createPaymentLink(workspaceId: string, orderId: string): Promise<{ order: Order; reused: boolean }> {
  // Before the claim: a failure here means no intent was requested, so the order stays free to retry.
  await ensureWebhookRegistered().catch((err) => {
    throw new HttpError(502, (err as Error).message);
  });
  const claim = await tx(async (c) => {
    const r = await c.query(
      `select *, extract(epoch from now() - link_started_at) as lock_age from orders where id = $1 and workspace_id = $2 for update`,
      [orderId, workspaceId],
    );
    const o = r.rows[0];
    if (!o) throw new HttpError(404, "Order not found");
    if (o.payment_intent_id) return { reused: true as const };
    if (o.status !== "draft") throw new HttpError(409, `Order is ${o.status}`);
    if (o.link_state === "creating" && Number(o.lock_age) < LINK_LOCK_SECONDS) throw new HttpError(409, "A payment link is already being created for this order");
    // "unknown", or a "creating" lock whose owner never finished: Ziina may already hold an intent for this order.
    if (o.link_state !== "none") throw new HttpError(409, "Ziina did not confirm the last attempt; check the dashboard before sending another link");
    await c.query("update orders set link_state = 'creating', link_started_at = now(), updated_at = now() where id = $1", [orderId]);
    return { reused: false as const, order: o as Order };
  });
  if (claim.reused) return { order: await tx((c) => reload(c, orderId)), reused: true };

  const cfg = config();
  const o = claim.order;
  let intent: PaymentIntentDto;
  try {
    intent = await ziina().createPaymentIntent({
      amount: o.amount_fils,
      currency_code: "AED",
      message: `${MERCHANT_NAME} · order ${o.ref}`,
      success_url: `${cfg.publicUrl}/paid?ref=${o.ref}&pi={PAYMENT_INTENT_ID}`,
      cancel_url: `${cfg.publicUrl}/paid?ref=${o.ref}&cancelled=1`,
      failure_url: `${cfg.publicUrl}/paid?ref=${o.ref}&failed=1`,
      test: cfg.testMode,
      expiry: String(Date.now() + 24 * 3600 * 1000),
    });
  } catch (err) {
    const unknown = err instanceof ZiinaError && err.status === null;
    await tx(async (c) => {
      await c.query("update orders set link_state = $2, updated_at = now() where id = $1", [orderId, unknown ? "unknown" : "none"]);
      await emit(c, workspaceId, "order.updated", await reload(c, orderId));
    });
    throw new HttpError(unknown ? 504 : 502, (err as Error).message);
  }

  const order = await tx(async (c) => {
    await c.query(
      `update orders set payment_intent_id = $2, payment_status = $3, redirect_url = $4, status = 'awaiting_payment',
              link_state = 'created', updated_at = now() where id = $1`,
      [orderId, intent.id, intent.status, intent.redirect_url ?? null],
    );
    const updated = await reload(c, orderId);
    const lines = updated.items.map((i) => `${i.qty} × ${i.name}`).join(", ");
    await addMessage(
      c,
      workspaceId,
      "merchant",
      `Thank you ${updated.customer_name}! ${lines}${updated.delivery_fils ? " + delivery" : ""}. Total ${formatAed(updated.amount_fils)}. Pay securely with Ziina: ${intent.redirect_url}`,
      orderId,
      { kind: "payment_link", url: intent.redirect_url, amount_fils: updated.amount_fils },
    );
    await emit(c, workspaceId, "order.updated", updated);
    return updated;
  });
  return { order, reused: false };
}

export interface ApplyResult {
  transition: Transition | "unknown_intent";
  order: Order | null;
}

/** Apply a payment-intent snapshot from a webhook or from the reconciler. Statuses only move forward. */
export async function applyIntent(c: Db, intent: PaymentIntentDto, via: "webhook" | "reconciler"): Promise<ApplyResult> {
  const r = await c.query("select * from orders where payment_intent_id = $1 for update", [intent.id]);
  const o = r.rows[0] as Order | undefined;
  if (!o) return { transition: "unknown_intent", order: null };
  const transition = paymentTransition(o.payment_status, intent.status);
  if (transition !== "apply") return { transition, order: await reload(c, o.id) };

  const next = orderStatusFor(o.status, intent.status);
  const becamePaid = next === "paid" && o.status !== "paid";
  await c.query(
    `update orders set payment_status = $2, status = $3, updated_at = now(),
            paid_via = case when $4 then $5 else paid_via end,
            paid_at = case when $4 then now() else paid_at end,
            card_brand = coalesce($6, card_brand), card_last_four = coalesce($7, card_last_four)
      where id = $1`,
    [o.id, intent.status, next, becamePaid, via, intent.card_details?.card_brand ?? null, intent.card_details?.card_last_four ?? null],
  );
  const updated = await reload(c, o.id);
  await emit(c, o.workspace_id, "order.updated", updated);
  if (becamePaid) {
    await addMessage(c, o.workspace_id, "system", `${updated.ref} paid · ${formatAed(updated.amount_fils)} · confirmed by ${via === "webhook" ? "signed Ziina webhook" : "reconciler (webhook never arrived)"}`, o.id);
  }
  return { transition, order: updated };
}

/** Refund the whole order. The refund id is generated once and reused on retry, so a repeat can be recognised as the same refund (the mock does this; Ziina's docs only ask for a client UUID). */
export async function refundOrder(workspaceId: string, orderId: string): Promise<Order> {
  const refund = await tx(async (c) => {
    const r = await c.query("select * from orders where id = $1 and workspace_id = $2 for update", [orderId, workspaceId]);
    const o = r.rows[0] as Order | undefined;
    if (!o) throw new HttpError(404, "Order not found");
    const existing = await c.query("select * from refunds where order_id = $1", [orderId]);
    if (existing.rows[0]) return existing.rows[0];
    if (o.status !== "paid" || !o.payment_intent_id) throw new HttpError(409, `Only paid orders can be refunded (this one is ${o.status})`);
    const ins = await c.query(
      "insert into refunds (id, order_id, payment_intent_id, amount_fils) values ($1,$2,$3,$4) returning *",
      [randomUUID(), orderId, o.payment_intent_id, o.amount_fils],
    );
    await c.query("update orders set status = 'refund_pending', updated_at = now() where id = $1", [orderId]);
    await emit(c, workspaceId, "order.updated", await reload(c, orderId));
    return ins.rows[0];
  });
  if (refund.status === "completed" || refund.status === "failed") return tx((c) => reload(c, orderId));

  const dto = await ziina()
    .createRefund({ id: refund.id, payment_intent_id: refund.payment_intent_id, amount: refund.amount_fils, currency_code: "AED", test: config().testMode })
    .catch((err) => {
      throw new HttpError(err instanceof ZiinaError && err.status === null ? 504 : 502, (err as Error).message);
    });
  return tx(async (c) => {
    await applyRefund(c, dto);
    return reload(c, orderId);
  });
}

export async function applyRefund(c: Db, dto: RefundDto): Promise<ApplyResult> {
  const r = await c.query("select * from refunds where id = $1 for update", [dto.id]);
  const refund = r.rows[0];
  if (!refund) return { transition: "unknown_intent", order: null };
  const transition = refund.status === "requested" ? "apply" : refundTransition(refund.status, dto.status);
  if (transition === "apply") {
    await c.query("update refunds set status = $2, updated_at = now() where id = $1", [dto.id, dto.status]);
    const orderStatus = dto.status === "completed" ? "refunded" : dto.status === "failed" ? "refund_failed" : "refund_pending";
    await c.query("update orders set status = $2, updated_at = now() where id = $1", [refund.order_id, orderStatus]);
  }
  const order = await reload(c, refund.order_id);
  if (transition === "apply") {
    await emit(c, order.workspace_id, "order.updated", order);
    if (dto.status === "completed") await addMessage(c, order.workspace_id, "system", `${order.ref} refunded · ${formatAed(order.amount_fils)}`, order.id);
  }
  return { transition, order };
}
