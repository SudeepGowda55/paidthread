import { randomUUID } from "node:crypto";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { closeDb, db } from "@/server/db";
import { handleCustomerMessage } from "@/server/orders/chat";
import { createDraft, createPaymentLink, getOrder, refundOrder } from "@/server/orders/service";
import { receiveWebhook, MOCK_SOURCE_IP_HEADER } from "@/server/webhooks/receiver";
import { sign } from "@/server/webhooks/verify";
import { sweep } from "@/server/reconcile/sweep";
import { ensureWorkspace } from "@/server/workspace";
import type { PaymentIntentDto, PaymentIntentStatus } from "@/server/ziina/types";

// The daily limit for model calls is counted in the test database too.
vi.mock("@/server/lib/rate-limit", () => ({ allow: async () => true }));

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

describe("chat", () => {
  const say = (text: string) => handleCustomerMessage(ws, text, "Ahmed", "test");
  const orders = async () => (await (await db()).query("select count(*)::int as n from orders where workspace_id = $1", [ws])).rows[0].n;
  const lastReply = async () => (await (await db()).query("select body from messages where workspace_id = $1 and author = 'assistant' order by id desc limit 1", [ws])).rows[0].body;

  it("asks the merchant instead of drafting a large or unreadable quantity", async () => {
    const before = await orders();
    for (const text of ["a hundred karak bottles please", "karak x 60", "5 dozen karak please"]) {
      expect((await say(text)).order).toBeNull();
      expect(await lastReply()).toBe("More than 50 of one item: confirm the quantity with the customer first.");
    }
    expect((await say("a few karak")).order).toBeNull();
    expect(await lastReply()).toBe("Quantity not clear for Karak chai bottle (500 ml): confirm the quantity with the customer first.");
    expect(await orders()).toBe(before);
  });

  it("applies a lone correction to a one-item draft and asks when there are two items", async () => {
    const first = (await say("3 maamoul boxes")).order!;
    const revised = (await say("actually make it 4")).order!;
    expect(revised.id).toBe(first.id);
    expect(revised.amount_fils).toBe(4 * 6500);
    const two = (await say("2 karak and a luqaimat")).order!;
    expect((await say("actually make it 4")).order).toBeNull();
    expect((await getOrder(await db(), ws, two.id))?.amount_fils).toBe(two.amount_fils);
    const answered = (await say("actually make it 4 karak")).order!;
    expect(answered.id).toBe(two.id);
    expect(answered.items.map((i) => [i.product_id, i.qty]).sort()).toEqual([["karak", 4], ["luqaimat", 1]]);
  });

  it("keeps the rest of the message in doubt when the quantity is answered", async () => {
    const first = (await say("2 karak")).order!;
    expect((await say("actually make it 60 karak and deliver to Marina")).order).toBeNull();
    const revised = (await say("actually make it 6")).order!;
    expect(revised.id).toBe(first.id);
    expect(revised.amount_fils).toBe(6 * 1800 + 1500);
    expect((await say("a few karak, deliver to Marina")).order).toBeNull();
    expect((await say("5")).order?.amount_fils).toBe(5 * 1800 + 1500);
    expect((await say("60 karak")).order).toBeNull();
    expect((await say("2 luqaimat please")).order?.items.map((i) => [i.product_id, i.qty])).toEqual([["luqaimat", 2]]);
  });

  it("still revises a model-made draft after the model failed for one message", async () => {
    vi.stubEnv("LLM_PROVIDER", "groq");
    vi.stubEnv("GROQ_API_KEY", "test");
    let answer: { product_id: string; qty: number }[] | null;
    let sent = "";
    vi.stubGlobal("fetch", async (_url: string, init: RequestInit) => {
      sent = JSON.parse(String(init.body)).messages[1].content;
      return answer ? Response.json({ choices: [{ message: { content: JSON.stringify({ kind: "order", items: answer }) } }] }) : new Response("busy", { status: 429 });
    });
    try {
      answer = [{ product_id: "maamoul", qty: 3 }];
      const first = (await say("3 maamoul boxes")).order!;
      answer = null;
      expect((await say("actually make it 4")).order).toBeNull();
      answer = [{ product_id: "maamoul", qty: 4 }];
      const revised = (await say("please make it 4 maamoul")).order!;
      expect(revised.id).toBe(first.id);
      expect(sent.split("\n")).toHaveLength(3);
      answer = [{ product_id: "maamoul", qty: 60 }];
      expect((await say("actually make it 60 and add a kunafa")).order).toBeNull();
      answer = [{ product_id: "maamoul", qty: 6 }];
      expect((await say("sorry, make it 6 maamoul")).order?.id).toBe(first.id);
      expect(sent).toContain("add a kunafa");
    } finally {
      vi.unstubAllEnvs();
    }
  });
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
