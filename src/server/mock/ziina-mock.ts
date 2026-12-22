/**
 * A stand-in for Ziina's payment API, following the request and response shapes in Ziina's published OpenAPI spec.
 * It is used when no Ziina token is configured. The merchant backend never imports this file: it reaches the mock
 * over HTTP at ZIINA_BASE_URL, exactly as it would reach api-v2.ziina.com.
 */
import { createHash, randomUUID } from "node:crypto";
import { db, tx } from "../db";
import { config } from "../config";
import { sign } from "../webhooks/verify";
import { MOCK_SOURCE_IP_HEADER } from "../webhooks/receiver";
import type { CreatePaymentIntentDto, InitiateRefundDto, PaymentIntentDto, PaymentIntentStatus, RefundDto, WebhookEvent } from "../ziina/types";
import { ZIINA_WEBHOOK_IPS } from "../ziina/types";

export class MockHttpError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

export type Defer = (task: () => Promise<void>) => void | Promise<void>;

export const accountIdFor = (token: string) => `acct_${createHash("sha256").update(token).digest("hex").slice(0, 12)}`;

const TEST_CARD = { card_brand: "visa", card_last_four: "4242", card_funding_type: "credit", card_category: "consumer", card_bin: "424242", card_issuer: "TEST BANK", card_country_code: "AE" } as const;

interface IntentRow {
  id: string;
  account_id: string;
  operation_id: string;
  amount: number;
  currency_code: string;
  message: string | null;
  status: PaymentIntentStatus;
  test: boolean;
  success_url: string | null;
  cancel_url: string | null;
  failure_url: string | null;
  expiry: string | null;
  latest_error: { message: string; code: string } | null;
  card_details: PaymentIntentDto["card_details"] | null;
  drop_webhooks: boolean;
  created_at: string;
}

function toDto(row: IntentRow): PaymentIntentDto {
  const publicUrl = config().publicUrl;
  return {
    id: row.id,
    account_id: row.account_id,
    amount: row.amount,
    tip_amount: 0,
    vat_amount: 0,
    settled: { amount: row.amount, tip_amount: 0, vat_amount: 0, currency_code: row.currency_code },
    fee_amount: row.status === "completed" ? Math.round(row.amount * 0.026) + 100 : 0,
    currency_code: row.currency_code,
    created_at: String(row.created_at),
    status: row.status,
    operation_id: row.operation_id,
    message: row.message ?? undefined,
    redirect_url: `${publicUrl}/pay/${row.id}`,
    embedded_url: `${publicUrl}/pay/${row.id}?embedded=1`,
    success_url: row.success_url ?? undefined,
    cancel_url: row.cancel_url ?? undefined,
    latest_error: row.latest_error,
    allow_tips: false,
    ...(row.card_details ? { card_details: row.card_details } : {}),
  };
}

export async function ensureAccount(accountId: string) {
  await (await db()).query("insert into ziina_mock.accounts (id) values ($1) on conflict do nothing", [accountId]);
}

export async function setWebhook(accountId: string, body: { url?: string; secret?: string }) {
  if (!body.url || !/^https?:\/\//.test(body.url)) throw new MockHttpError(400, "url must be a valid URL");
  if (new URL(config().publicUrl).origin !== (URL.canParse(body.url) ? new URL(body.url).origin : "")) throw new MockHttpError(400, `url must be on ${config().publicUrl}`);
  await ensureAccount(accountId);
  await (await db()).query("update ziina_mock.accounts set webhook_url = $2, webhook_secret = $3 where id = $1", [accountId, body.url, body.secret ?? null]);
  return { success: true };
}

export async function deleteWebhook(accountId: string) {
  await (await db()).query("update ziina_mock.accounts set webhook_url = null, webhook_secret = null where id = $1", [accountId]);
  return { success: true };
}

export async function createIntent(accountId: string, body: CreatePaymentIntentDto): Promise<PaymentIntentDto> {
  if (!Number.isInteger(body.amount) || body.amount < 200) throw new MockHttpError(400, "amount must be an integer of at least 200 (2 AED)");
  if (!body.currency_code || !/^[A-Z]{3}$/.test(body.currency_code)) throw new MockHttpError(400, "currency_code must be a 3-letter ISO-4217 code");
  if (body.expiry !== undefined && !(Number(body.expiry) > Date.now())) throw new MockHttpError(400, "expiry must be a future date");
  if (body.test === false) throw new MockHttpError(400, "This mock only creates test payment intents");
  // The hosted page redirects to these from this site's own domain, so the mock only takes this site's URLs.
  for (const key of ["success_url", "cancel_url", "failure_url"] as const) {
    const url = body[key];
    if (url && !(URL.canParse(url) && new URL(url).origin === new URL(config().publicUrl).origin)) throw new MockHttpError(400, `${key} must be a URL on ${config().publicUrl}`);
  }
  await ensureAccount(accountId);
  const r = await (await db()).query(
    `insert into ziina_mock.payment_intents (id, account_id, operation_id, amount, currency_code, message, status, test, success_url, cancel_url, failure_url, expiry, created_at)
     values ($1,$2,$3,$4,$5,$6,'requires_payment_instrument',true,$7,$8,$9,$10,$11) returning *`,
    [randomUUID(), accountId, randomUUID(), body.amount, body.currency_code, body.message ?? null, body.success_url ?? null, body.cancel_url ?? null, body.failure_url ?? null, body.expiry ? Number(body.expiry) : null, Date.now()],
  );
  return toDto(r.rows[0]);
}

async function loadIntent(id: string, accountId?: string): Promise<IntentRow> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) throw new MockHttpError(404, "Payment intent not found");
  const pool = await db();
  // An unpaid intent past its expiry is canceled.
  await pool.query(
    `update ziina_mock.payment_intents set status = 'canceled' where id = $1 and status = 'requires_payment_instrument' and expiry is not null and expiry < $2`,
    [id, Date.now()],
  );
  const r = await pool.query("select * from ziina_mock.payment_intents where id = $1", [id]);
  const row = r.rows[0] as IntentRow | undefined;
  if (!row || (accountId && row.account_id !== accountId)) throw new MockHttpError(404, "Payment intent not found");
  return row;
}

export async function getIntent(accountId: string | undefined, id: string) {
  return toDto(await loadIntent(id, accountId));
}

export async function setDropWebhooks(id: string, drop: boolean) {
  await loadIntent(id);
  await (await db()).query("update ziina_mock.payment_intents set drop_webhooks = $2 where id = $1", [id, drop]);
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** The hosted payment page calls this. The card is charged in two steps (pending, then final), each with a webhook. */
export async function pay(id: string, outcome: "success" | "decline", defer: Defer): Promise<PaymentIntentDto> {
  const row = await tx(async (c) => {
    const r = await c.query("select * from ziina_mock.payment_intents where id = $1 for update", [id]);
    const intent = r.rows[0] as IntentRow | undefined;
    if (!intent) throw new MockHttpError(404, "Payment intent not found");
    if (intent.status !== "requires_payment_instrument") throw new MockHttpError(409, `Payment intent is ${intent.status}`);
    const u = await c.query("update ziina_mock.payment_intents set status = 'pending', latest_error = null where id = $1 returning *", [id]);
    return u.rows[0] as IntentRow;
  });
  await deliver(row.account_id, { event: "payment_intent.status.updated", data: toDto(row) }, row.drop_webhooks, defer);

  defer(async () => {
    await sleep(1200);
    const final = await tx(async (c) => {
      const u =
        outcome === "success"
          ? await c.query("update ziina_mock.payment_intents set status = 'completed', card_details = $2 where id = $1 returning *", [id, JSON.stringify(TEST_CARD)])
          : await c.query("update ziina_mock.payment_intents set status = 'failed', latest_error = $2 where id = $1 returning *", [id, JSON.stringify({ message: "Card declined (simulated)", code: "402" })]);
      return u.rows[0] as IntentRow;
    });
    await deliver(final.account_id, { event: "payment_intent.status.updated", data: toDto(final) }, final.drop_webhooks, async (t) => t());
  });
  return toDto(row);
}

export async function createRefund(accountId: string, body: InitiateRefundDto, defer: Defer): Promise<RefundDto> {
  if (!body.id || !/^[0-9a-f-]{36}$/i.test(body.id)) throw new MockHttpError(400, "id must be a client-generated UUID");
  const intent = await loadIntent(body.payment_intent_id, accountId);
  const existing = await (await db()).query("select * from ziina_mock.refunds where id = $1", [body.id]);
  if (existing.rows[0]) return refundDto(existing.rows[0]); // Same id: same refund, never a second one.
  if (intent.status !== "completed") throw new MockHttpError(400, "Only completed payments can be refunded");
  const refunded = await (await db()).query("select coalesce(sum(amount),0)::int as total from ziina_mock.refunds where payment_intent_id = $1 and status <> 'failed'", [intent.id]);
  const amount = body.amount ?? intent.amount;
  if (amount + refunded.rows[0].total > intent.amount) throw new MockHttpError(400, "Refund exceeds the amount paid");
  const r = await (await db()).query(
    "insert into ziina_mock.refunds (id, payment_intent_id, amount, currency_code, status, created_at) values ($1,$2,$3,$4,'pending',$5) returning *",
    [body.id, intent.id, amount, body.currency_code ?? intent.currency_code, Date.now()],
  );
  defer(async () => {
    await sleep(1500);
    const done = await (await db()).query("update ziina_mock.refunds set status = 'completed' where id = $1 returning *", [body.id]);
    await deliver(accountId, { event: "refund.status.updated", data: refundDto(done.rows[0]) }, false, async (t) => t());
  });
  return refundDto(r.rows[0]);
}

export async function getRefund(accountId: string, id: string): Promise<RefundDto> {
  const r = await (await db()).query(
    "select r.* from ziina_mock.refunds r join ziina_mock.payment_intents p on p.id = r.payment_intent_id where r.id = $1 and p.account_id = $2",
    [id, accountId],
  );
  if (!r.rows[0]) throw new MockHttpError(404, "Refund not found");
  return refundDto(r.rows[0]);
}

function refundDto(row: { id: string; payment_intent_id: string; amount: number; currency_code: string; status: RefundDto["status"]; created_at: string }): RefundDto {
  return { id: row.id, payment_intent_id: row.payment_intent_id, amount: row.amount, currency_code: row.currency_code, status: row.status, created_at: String(row.created_at), error: null };
}

const RETRY_DELAYS_MS = [1000, 2000, 4000];

/** POST the event to the account's webhook URL, signed like Ziina signs it. A non-2xx answer is retried three times. */
async function deliver(accountId: string, event: WebhookEvent, drop: boolean, defer: Defer) {
  const pool = await db();
  const acct = (await pool.query("select * from ziina_mock.accounts where id = $1", [accountId])).rows[0];
  const log = (attempt: number, outcome: string, httpStatus: number | null) =>
    pool.query("insert into ziina_mock.deliveries (account_id, event, object_id, status, attempt, outcome, http_status) values ($1,$2,$3,$4,$5,$6,$7)", [
      accountId, event.event, event.data.id, event.data.status, attempt, outcome, httpStatus,
    ]);
  if (!acct?.webhook_url) return void (await log(0, "no_webhook_url", null));
  if (drop) {
    for (let attempt = 1; attempt <= 1 + RETRY_DELAYS_MS.length; attempt++) await log(attempt, "lost_in_transit", null);
    return;
  }
  const raw = JSON.stringify(event);
  const headers: Record<string, string> = { "content-type": "application/json", [MOCK_SOURCE_IP_HEADER]: ZIINA_WEBHOOK_IPS[0] };
  if (acct.webhook_secret) headers["x-hmac-signature"] = sign(raw, acct.webhook_secret);

  const attempt = async (n: number): Promise<boolean> => {
    try {
      const res = await fetch(acct.webhook_url, { method: "POST", headers, body: raw, signal: AbortSignal.timeout(8000) });
      await log(n, res.ok ? "delivered" : "rejected", res.status);
      return res.ok;
    } catch {
      await log(n, "unreachable", null);
      return false;
    }
  };
  if (await attempt(1)) return;
  await defer(async () => {
    for (let i = 0; i < RETRY_DELAYS_MS.length; i++) {
      await sleep(RETRY_DELAYS_MS[i]);
      if (await attempt(i + 2)) return;
    }
  });
}
