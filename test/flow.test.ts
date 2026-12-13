import { randomUUID } from "node:crypto";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { closeDb, db } from "@/server/db";
import { createDraft, createPaymentLink, getOrder, refundOrder } from "@/server/orders/service";
import { receiveWebhook, MOCK_SOURCE_IP_HEADER } from "@/server/webhooks/receiver";
import { sign } from "@/server/webhooks/verify";
import { sweep } from "@/server/reconcile/sweep";
import { ensureWorkspace } from "@/server/workspace";
import type { PaymentIntentDto, PaymentIntentStatus } from "@/server/ziina/types";

/** A fake Ziina behind fetch: counts calls and lets each test decide the intent's status. */
function fakeZiina() {
  const intents = new Map<string, PaymentIntentDto>();
  const calls = { create: 0, get: 0, refund: 0 };
  const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    const path = new URL(url).pathname;
    await new Promise((r) => setTimeout(r, 40));
    if (init?.method === "POST" && path.endsWith("/payment_intent")) {
      calls.create++;
      const body = JSON.parse(String(init.body));
      const intent = intentDto(randomUUID(), body.amount, "requires_payment_instrument");
      intents.set(intent.id, intent);
      return Response.json(intent);
    }
    if (path.includes("/payment_intent/")) {
      calls.get++;
      return Response.json(intents.get(path.split("/").pop()!));
    }
    if (init?.method === "POST" && path.endsWith("/refund")) {
      calls.refund++;
      const body = JSON.parse(String(init.body));
      return Response.json({ id: body.id, payment_intent_id: body.payment_intent_id, amount: body.amount, currency_code: "AED", status: "pending", created_at: String(Date.now()) });
    }
    return new Response("not found", { status: 404 });
  });
  vi.stubGlobal("fetch", fetchMock);
  return { intents, calls };
}

function intentDto(id: string, amount: number, status: PaymentIntentStatus): PaymentIntentDto {
  return {
    id, account_id: "acct_test", amount, tip_amount: 0, vat_amount: 0,
    settled: { amount, tip_amount: 0, vat_amount: 0, currency_code: "AED" },
    currency_code: "AED", created_at: String(Date.now()), status, operation_id: randomUUID(),
    redirect_url: `http://test.local/pay/${id}`,
  };
}

function webhook(intent: PaymentIntentDto, status: PaymentIntentStatus, opts: { secret?: string; ip?: string } = {}) {
  const raw = JSON.stringify({ event: "payment_intent.status.updated", data: { ...intent, status } });
  const headers = new Headers({ "x-hmac-signature": sign(raw, opts.secret ?? "test-secret"), [MOCK_SOURCE_IP_HEADER]: opts.ip ?? "3.29.184.186" });
  return receiveWebhook(raw, headers);
}

const ws = randomUUID();

async function draft() {
  return createDraft(ws, { customer_name: "Ahmed", items: [{ product_id: "date-cookies", qty: 2 }], delivery: true });
}

beforeEach(async () => {
  await ensureWorkspace(ws);
  await (await db()).query("delete from reconcile_runs");
});

afterAll(async () => {
  await (await db()).query("delete from workspaces where id = $1", [ws]);
  await closeDb();
});

describe("payment link", () => {
  it("creates exactly one payment intent when five clicks race", async () => {
    const z = fakeZiina();
    const order = await draft();
    const results = await Promise.allSettled(Array.from({ length: 5 }, () => createPaymentLink(ws, order.id)));
    const ok = results.filter((r) => r.status === "fulfilled");
    expect(z.calls.create).toBe(1);
    expect(ok.length).toBeGreaterThanOrEqual(1);
    const again = await createPaymentLink(ws, order.id);
    expect(again.reused).toBe(true);
    expect(z.calls.create).toBe(1);
    expect((await getOrder(await db(), ws, order.id))?.status).toBe("awaiting_payment");
  });
});

describe("webhooks", () => {
  it("rejects forged signatures and unknown addresses without touching the order", async () => {
    const z = fakeZiina();
    const { order } = await createPaymentLink(ws, (await draft()).id);
    const intent = z.intents.get(order.payment_intent_id!)!;
    expect(await webhook(intent, "completed", { secret: "guess" })).toEqual({ httpStatus: 401, outcome: "bad_signature" });
    expect(await webhook(intent, "completed", { ip: "185.220.101.4" })).toEqual({ httpStatus: 403, outcome: "ip_blocked" });
    expect((await getOrder(await db(), ws, order.id))?.status).toBe("awaiting_payment");
  });

  it("handles duplicates and out-of-order delivery, and still answers 200", async () => {
    const z = fakeZiina();
    const { order } = await createPaymentLink(ws, (await draft()).id);
    const intent = z.intents.get(order.payment_intent_id!)!;
    expect((await webhook(intent, "completed")).outcome).toBe("applied");
    expect(await webhook(intent, "completed")).toEqual({ httpStatus: 200, outcome: "duplicate" });
    expect(await webhook(intent, "pending")).toEqual({ httpStatus: 200, outcome: "stale" });
    const after = await getOrder(await db(), ws, order.id);
    expect(after?.status).toBe("paid");
    expect(after?.paid_via).toBe("webhook");
  });
});

describe("reconciler", () => {
  it("marks an order paid when its webhook never arrived", async () => {
    const z = fakeZiina();
    const { order } = await createPaymentLink(ws, (await draft()).id);
    z.intents.set(order.payment_intent_id!, { ...z.intents.get(order.payment_intent_id!)!, status: "completed" });
    const result = await sweep();
    expect(result.fixed.map((f) => f.ref)).toContain(order.ref);
    const after = await getOrder(await db(), ws, order.id);
    expect(after?.status).toBe("paid");
    expect(after?.paid_via).toBe("reconciler");
    // The late webhook that finally shows up changes nothing.
    expect((await webhook(z.intents.get(order.payment_intent_id!)!, "completed")).outcome).toBe("duplicate");
  });

  it("does not run twice at the same moment", async () => {
    fakeZiina();
    const [a, b] = await Promise.all([sweep(), sweep()]);
    expect([a.skipped, b.skipped].filter(Boolean)).toHaveLength(1);
  });
});

describe("refund", () => {
  it("reuses one refund id however many times it is pressed", async () => {
    const z = fakeZiina();
    const { order } = await createPaymentLink(ws, (await draft()).id);
    await webhook(z.intents.get(order.payment_intent_id!)!, "completed");
    await refundOrder(ws, order.id);
    await refundOrder(ws, order.id);
    const ids = new Set(z.calls.refund ? (await (await db()).query("select id from refunds where order_id = $1", [order.id])).rows.map((r) => r.id) : []);
    expect(ids.size).toBe(1);
    expect((await getOrder(await db(), ws, order.id))?.status).toBe("refund_pending");
  });
});
