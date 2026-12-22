import { afterEach, describe, expect, it, vi } from "vitest";
import { isAllowedIp, sign, sourceIp, verifySignature } from "@/server/webhooks/verify";
import { orderStatusFor, paymentTransition, refundTransition } from "@/server/orders/state";
import { priceOrder } from "@/server/lib/money";
import { parseOrder, ruleParse } from "@/server/parser/order-parser";
import { SEED_CATALOGUE } from "@/server/workspace";
import { ZIINA_WEBHOOK_IPS } from "@/server/ziina/types";

describe("webhook signature", () => {
  const raw = '{"event":"payment_intent.status.updated","data":{"id":"x","status":"completed"}}';
  it("accepts the hex HMAC-SHA256 of the exact raw body", () => {
    expect(verifySignature(raw, sign(raw, "s3cret"), "s3cret")).toBe(true);
  });
  it("rejects a different secret, a re-serialised body, and junk headers", () => {
    expect(verifySignature(raw, sign(raw, "guess"), "s3cret")).toBe(false);
    const reformatted = JSON.stringify(JSON.parse(raw), null, 2);
    expect(verifySignature(reformatted, sign(raw, "s3cret"), "s3cret")).toBe(false);
    expect(verifySignature(raw, null, "s3cret")).toBe(false);
    expect(verifySignature(raw, "not-hex", "s3cret")).toBe(false);
  });
});

describe("source address", () => {
  it("allows only Ziina's published addresses", () => {
    expect(isAllowedIp("3.29.184.186", ZIINA_WEBHOOK_IPS)).toBe(true);
    expect(isAllowedIp("::ffff:13.202.161.181", ZIINA_WEBHOOK_IPS)).toBe(true);
    expect(isAllowedIp("185.220.101.4", ZIINA_WEBHOOK_IPS)).toBe(false);
    expect(isAllowedIp(null, ZIINA_WEBHOOK_IPS)).toBe(false);
  });
  it("reads the left-most X-Forwarded-For hop", () => {
    expect(sourceIp(new Headers({ "x-forwarded-for": "3.29.190.95, 10.0.0.1" }))).toBe("3.29.190.95");
  });
});

describe("payment status only moves forward", () => {
  it("applies progress, ignores repeats and anything older", () => {
    expect(paymentTransition(null, "pending")).toBe("apply");
    expect(paymentTransition("requires_payment_instrument", "pending")).toBe("apply");
    expect(paymentTransition("pending", "completed")).toBe("apply");
    expect(paymentTransition("completed", "completed")).toBe("duplicate");
    expect(paymentTransition("completed", "pending")).toBe("stale");
    expect(paymentTransition("pending", "requires_payment_instrument")).toBe("stale");
  });
  it("never leaves a terminal status", () => {
    expect(paymentTransition("failed", "completed")).toBe("stale");
    expect(paymentTransition("canceled", "completed")).toBe("stale");
  });
  it("maps intent status to order status only while awaiting payment", () => {
    expect(orderStatusFor("awaiting_payment", "completed")).toBe("paid");
    expect(orderStatusFor("awaiting_payment", "canceled")).toBe("expired");
    expect(orderStatusFor("refunded", "completed")).toBe("refunded");
  });
  it("treats refunds the same way", () => {
    expect(refundTransition("pending", "completed")).toBe("apply");
    expect(refundTransition("completed", "pending")).toBe("stale");
  });
});

describe("pricing", () => {
  it("prices from the catalogue in fils, merges lines and adds delivery under the threshold", () => {
    const p = priceOrder(SEED_CATALOGUE, [{ product_id: "date-cookies", qty: 1 }, { product_id: "date-cookies", qty: 1 }, { product_id: "karak", qty: 1 }], true);
    expect(p.items).toHaveLength(2);
    expect(p.subtotal_fils).toBe(2 * 4800 + 1800);
    expect(p.delivery_fils).toBe(1500);
    expect(p.amount_fils).toBe(12900);
  });
  it("drops the delivery fee from AED 200", () => {
    expect(priceOrder(SEED_CATALOGUE, [{ product_id: "saffron-milk-cake", qty: 2 }], true).delivery_fils).toBe(0);
  });
  it("refuses unknown, sold-out and silly quantities", () => {
    expect(() => priceOrder(SEED_CATALOGUE, [{ product_id: "caviar", qty: 1 }], false)).toThrow();
    expect(() => priceOrder(SEED_CATALOGUE, [{ product_id: "rose-cake", qty: 1 }], false)).toThrow();
    expect(() => priceOrder(SEED_CATALOGUE, [{ product_id: "karak", qty: 0 }], false)).toThrow();
    expect(() => priceOrder(SEED_CATALOGUE, [{ product_id: "karak", qty: 1.5 }], false)).toThrow();
  });
});

describe("rule-based parser (fallback when no model is available)", () => {
  it("reads quantities, products, recipient and delivery", () => {
    const r = ruleParse(["Hi! 2 boxes of date cookies and a karak for Ahmed, deliver to Marina please"], SEED_CATALOGUE);
    expect(r.items).toEqual(expect.arrayContaining([{ product_id: "date-cookies", qty: 2 }, { product_id: "karak", qty: 1 }]));
    expect(r.customer_name).toBe("Ahmed");
    expect(r.delivery).toBe(true);
  });
  it("applies a later correction and flags sold-out items", () => {
    const r = ruleParse(["one kunafa and the rose cake please", "actually make it 3 kunafa, pick up"], SEED_CATALOGUE);
    expect(r.items).toEqual([{ product_id: "kunafa-cheesecake", qty: 3 }]);
    expect(r.unavailable).toEqual(["Rose & cardamom celebration cake"]);
    expect(r.delivery).toBe(false);
  });
  const read = (...messages: string[]) => {
    const r = ruleParse(messages, SEED_CATALOGUE);
    return r.unclear.length ? "ask" : r.items.map((i) => `${i.product_id} ${i.qty}`).join(", ");
  };
  it.each([
    ["a hundred karak bottles please", "karak 100"],
    ["twenty five karak", "karak 25"],
    ["karak x 60", "karak 60"],
    ["karak bottles x60 and a luqaimat", "karak 60, luqaimat 1"],
    ["a luqaimat and karak × 60", "luqaimat 1, karak 60"],
    ["60x karak", "karak 60"],
    ["1,000 karak", "karak 1000"],
    ["٦٠ karak", "karak 60"],
    ["5 dozen karak please", "karak 60"],
    ["half a dozen karak", "karak 6"],
    ["luqaimat 1, karak 3", "luqaimat 1, karak 3"],
    ["2 loaves of bread", "sourdough 2"],
    ["2 karak less sugar, pick up at 6, many thanks", "karak 2"],
    ["a single karak", "karak 1"],
    ["2 karak, call 050 123 4567, deliver to Al Warqa 3", "karak 2"],
    ["deliver to Al Warqa 3, 2 karak", "karak 2"],
    ["3 karak to villa 12, Jumeirah 1 by 5 pm", "karak 3"],
    // The pack size in a menu name is not a quantity.
    ["Luqaimat tray (20) please", "luqaimat 1"],
    ["Luqaimat trays (20) x 2", "luqaimat 2"],
    ["1 Date cookie box (12) and 2 Luqaimat tray (20)", "date-cookies 1, luqaimat 2"],
    ["2 boxes of 12 date cookies", "date-cookies 2"],
    ["1 × Luqaimat tray (20), 2 × Karak chai bottle (500 ml). Total AED 76.00.", "luqaimat 1, karak 2"],
    // Other numbers next to a clear quantity.
    ["2 karak please, my number is +971 50 123 4567", "karak 2"],
    ["050 123 4567 60 karak", "karak 60"],
    ["my number +971 50 123 4567 2 karak please", "karak 2"],
    ["2 karak, +44 7700 900123", "karak 2"],
    ["2 karak for 24 December", "karak 2"],
    ["2 karak on 24/12", "karak 2"],
    ["2 karak to unit 304, Marina Gate", "karak 2"],
    ["one kunafa for ten people, pick up", "kunafa-cheesecake 1"],
    ["2 karak around 6", "karak 2"],
    ["2 karak between 4 and 6", "karak 2"],
    ["2 karak. Order #4521 last time was great", "karak 2"],
    ["in june 60 karak", "karak 60"],
  ])("reads %s", (message, want) => expect(read(message)).toBe(want));
  it.each([
    "one hundred and twenty karak", "a few karak", "karak, a few please", "dozens of karak", "2.5 karak", "one and a half dozen karak", "5-6 karak", "2k karak", "karak 2 luqaimat",
    "karak deliver to Marina 60", "2 karak deliver to Marina and make it 60", "a carton of karak", "karak and kunafa, 2 each", "karak for the shop 60 bottles", "karak for 60 people", "60 bottles",
    "is the luqaimat tray 20 pieces?", "3 maamoul, sorry 4 maamoul", "2 karak please, yes 2 karak", "karak for the office 60", "karak by 60", "karak please, 12 Marina Street",
    "2 karak, make that 60", "2 karak and 3 brownies", "karak two to three", "send 4 or 5 karak",
  ])("asks instead of guessing: %s", (message) => expect(read(message)).toBe("ask"));
  it("applies a lone new quantity only when the order has exactly one item", () => {
    expect(read("3 maamoul boxes", "actually make it 4")).toBe("maamoul 4");
    expect(read("2 sourdough loaves", "sorry, 3")).toBe("sourdough 3");
    expect(read("3 maamoul boxes and a karak", "actually make it 4")).toBe("ask");
    expect(read("actually make it 4")).toBe("ask");
    expect(read("3 maamoul", "make it 2 more")).toBe("ask");
    expect(read("3 maamoul", "actually add 2 maamoul")).toBe("ask");
    expect(read("3 maamoul", "actually no maamoul")).toBe("ask");
    expect(read("3 maamoul", "actually deliver to Al Warqa 5")).toBe("maamoul 3");
    expect(read("3 maamoul", "actually deliver the maamoul to villa 12")).toBe("maamoul 3");
  });
  it("takes the next clear quantity as the answer to a question", () => {
    expect(read("a few karak", "yes 5")).toBe("karak 5");
    expect(read("60 karak", "20 karak")).toBe("karak 20");
    expect(read("3 maamoul, sorry 4 maamoul", "4 maamoul")).toBe("maamoul 4");
    expect(read("2 karak and a luqaimat", "actually make it 4", "4 karak")).toBe("karak 4, luqaimat 1");
    expect(read("a few karak", "2 luqaimat")).toBe("ask");
    expect(read("2 karak", "yes 2", "thanks")).toBe("karak 2");
    expect(read("a few karak", "add 2 more karak")).toBe("ask");
  });
});

describe("model answers", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });
  it("keeps a quantity above the limit instead of falling back to the rules", async () => {
    vi.stubEnv("LLM_PROVIDER", "groq");
    vi.stubEnv("GROQ_API_KEY", "test");
    const content = JSON.stringify({ kind: "order", items: [{ product_id: "karak", qty: 100 }] });
    vi.stubGlobal("fetch", async () => Response.json({ choices: [{ message: { content } }] }));
    const r = await parseOrder(["a hundred karak bottles please"], SEED_CATALOGUE, true);
    expect(r.parser).toMatch(/^groq:/);
    expect(r.items).toEqual([{ product_id: "karak", qty: 100 }]);
  });
});
