# Paid Thread

**From chat order to proven payment.** Paid Thread reads a customer's chat order, prices it from the shop's menu, sends a Ziina payment link, and marks the order paid only on a signed webhook. When a webhook never arrives, a reconciler asks Ziina's API directly.

Live: https://paidthread.sudeepgowda.tech · Console: https://paidthread.sudeepgowda.tech/console · Walkthrough on YouTube: https://youtu.be/S2qg51L5mYE

https://github.com/user-attachments/assets/8c38ae4f-1b37-47a5-8b55-c33ffd62447c

Many small businesses sell inside Instagram and WhatsApp chats. ZiiBoard already turns an amount the merchant types into a payment link, but the merchant still reads the chat, adds up the order by hand, and later checks by hand who paid. And a webhook that is lost in transit (Ziina retries a delivery three times, then stops) leaves a paying customer marked unpaid. Paid Thread does the reading, the pricing and the proving.

> Independent prototype. It is built around what Ziina's public product pages and API documentation say Payment Links, ZiiBoard and the Payment Intent, Refund and Webhook APIs do. It is not affiliated with Ziina and uses none of its data. With no Ziina token, it runs against a bundled mock that follows Ziina's published OpenAPI spec. The bakery, its customers and every order in the demo are synthetic.

## What it does

| | |
|---|---|
| **Read the chat** | A model (Groq `openai/gpt-oss-20b`, falling back to `qwen/qwen3.8-27b`, `gpt-oss-120b` and then Kimi K3.1 on Amazon Bedrock when Groq is out of quota) reads the customer's messages, including later corrections ("actually make it 4"), and returns menu ids and quantities only. The server validates them with zod, drops sold-out items, and asks the merchant to clarify anything off-menu, any quantity above 50, and any quantity the rules cannot read. A rule-based parser takes over if the model is unavailable or rate limited. |
| **Price it from the menu** | Every line is priced from the products table in fils (AED 129.00 = 12,900), with delivery under AED 200. The model never sees or states a price. The merchant gets a draft card. |
| **One link per order** | "Send Ziina link" creates one payment intent, however many times it is pressed, and posts the link into the chat. |
| **Signed, or it didn't happen** | The order turns paid only on a webhook from Ziina's four published addresses whose `X-Hmac-Signature` matches the raw body. Duplicates and late, older statuses are logged and ignored. |
| **Pick up the dropped stitch** | Any order that hears nothing for the threshold is read straight from `GET /payment_intent/{id}` and settled. |
| **Refunds** | One refund per order with a client UUID made once, so a retry sends the same id. |
| **Ledger** | Every webhook request (accepted or not) with its address and HMAC result, every delivery the API attempted, and a "try to break it" panel that fires forged, wrong-address, replayed and late webhooks at the live endpoint. |

## How it works

```
customer chat ──► order parser ──► orders service ──► Ziina API  POST /payment_intent
 (simulated)     model → zod →     Postgres,            │ redirect_url
                 menu ids only     row lock             ▼
                                      ▲            hosted page (customer pays)
      console ◄── SSE ◄── outbox      │                 │ payment_intent.status.updated
   (Last-Event-ID)        table  ◄────┤                 ▼
                                      ├──── webhook receiver: IP allowlist + HMAC on raw body,
                                      │     forward-only status, 200 for repeats
                                      └──── reconciler: GET /payment_intent/{id} for silent orders
                                            (advisory lock + FOR UPDATE SKIP LOCKED)
```

- **One payment intent per order** (`src/server/orders/service.ts`). Ziina's `POST /payment_intent` takes no idempotency key (`operation_id` only comes back in the response), so the order row is the lock: `SELECT … FOR UPDATE`, mark it `creating`, call Ziina, store the intent. Later clicks get the stored link; a click inside the lock window gets a 409. A create call that times out leaves the order `unknown` rather than quietly creating a second link, because the API cannot look an intent up by a client key.
- **Webhook receiver** (`src/server/webhooks/`). Reads the raw body, checks the source address against `3.29.184.186, 3.29.190.95, 20.233.47.127, 13.202.161.181`, checks the hex HMAC-SHA256 with a constant-time compare. Nothing in the body changes an order until both pass; rejected requests are parsed only to log them. Every request is written to a `webhook_events` table in the same transaction as the change it causes.
- **Forward-only status** (`src/server/orders/state.ts`). Ziina's events carry no id or sequence number and failed deliveries are retried, so the same status can arrive twice and an older one can arrive late. A status applies only if it ranks above the current one; `completed`, `failed` and `canceled` never change. The route still answers 200 so Ziina stops retrying.
- **Reconciler** (`src/server/reconcile/sweep.ts`). Picks orders that have waited past `RECONCILE_AFTER_SECONDS`, using a transaction-scoped advisory lock and `FOR UPDATE SKIP LOCKED`, so several sweeps (open consoles, a cron, more instances) never poll an order twice. A test caught two sweeps running at once before the lock was added.
- **Outbox + SSE** (`src/server/events.ts`, `src/app/api/events`). Each state change writes an `events` row in the same transaction; the console tails it over server-sent events and resumes with `Last-Event-ID`, which works across serverless instances.
- **Ziina mock** (`src/server/mock/ziina-mock.ts`). Same paths, bodies and responses as `api-v2.ziina.com/api` from the public OpenAPI spec: payment intents (statuses, expiry, test mode, 2 AED minimum), refunds (idempotent by id, no over-refund), webhook registration, signed deliveries with three retries, and a hosted test page with a "network fault" switch that loses every delivery for one payment. The backend reaches it only over HTTP, so switching to Ziina is environment variables only (base URL, token, webhook secret).
- **Sandboxes.** Each visitor gets a private workspace (cookie) with its own seeded menu, chat and orders.

## Results (synthetic, with caveats)

**Chaos run** (`npx tsx scripts/chaos.ts 200`, `data/chaos-200.json`): 200 orders through the real routes against the mock. The link button was pressed three times at once for every order; 42 payments lost every webhook (first try and all retries), 42 got each webhook twice, 17 got an older status late, 13 cards were declined. Each order was then compared with the mock's own record of the payment.

| | |
|---|---|
| Orders matching the payment record | 200 / 200 |
| Orders marked paid that weren't | 0 |
| Paid orders missed | 0 |
| Payment intents created from 600 racing clicks | 200 (400 clicks refused with 409) |
| Lost-webhook payments settled by the reconciler | 42 / 42 (38 paid, 4 declined), median 24 s, max 26 s (threshold 20 s) |
| Injected duplicates / late statuses | 42 ignored as duplicate, 17 ignored as older |

**Order parser** (`npx tsx scripts/parser-eval.ts`, `data/parser-eval.json`): 30 chat orders with planted answers; a case counts only if every product, quantity and the delivery flag are right. `groq:openai/gpt-oss-20b`: 30 / 30. `groq:qwen/qwen3.8-27b` (used when the first model is rate limited): 30 / 30. Rule-based fallback: 23 / 30, after its rules were extended with these cases in view.

What these do **not** show: behaviour against Ziina's real API and network (I have no Ziina business account, so everything runs on the mock, on one machine), real chat traffic (I wrote all 30 parser cases, so read them as a smoke test, not a benchmark), or load. The 20 s reconciler threshold is short for the demo; production would wait longer.

## Run it

Node 22+, Postgres.

```bash
npm install
createdb paidthread && createdb paidthread_test
cp .env.example .env            # set GROQ_API_KEY to use the model; without it the rule parser runs
npm test                        # 86 tests: signatures, address check, state rules, pricing, parser, racing clicks, missed webhooks, refunds
npm run typecheck
npm run dev                     # http://localhost:4620
npx tsx scripts/chaos.ts 200    # needs the dev server and the same ZIINA_WEBHOOK_SECRET
```

To use the real API: `ZIINA_BASE_URL=https://api-v2.ziina.com/api`, `ZIINA_TOKEN` with `write_payment_intents`, `write_refunds` and `write_webhooks`, a `ZIINA_WEBHOOK_SECRET`, and `ZIINA_TEST_MODE=true`.

## API

```
POST /api/chat                 {text, contact}                    customer message -> parsed, priced draft
POST /api/orders               {customer_name, items, delivery}   draft without the chat
GET  /api/orders                                                  this sandbox's orders
POST /api/orders/:id/link                                         create (or return) the Ziina payment link
POST /api/orders/:id/refund                                       full refund, idempotent
POST /api/webhooks/ziina       raw Ziina event                    IP + HMAC checked, forward-only apply
POST /api/reconcile                                               sweep orders whose webhook never came
GET  /api/events                                                  server-sent events (Last-Event-ID)
GET  /api/ledger                                                  counts, webhook log, delivery log
POST /api/probe                {kind}                             forged_signature | wrong_ip | replay | stale

Mock Ziina (same paths and bodies as api-v2.ziina.com/api):
POST /api/mock-ziina/payment_intent    GET /api/mock-ziina/payment_intent/:id
POST /api/mock-ziina/refund            GET /api/mock-ziina/refund/:id
POST /api/mock-ziina/webhook           DELETE /api/mock-ziina/webhook
```

```bash
curl -c jar -b jar -X POST https://paidthread.sudeepgowda.tech/api/chat -H 'content-type: application/json' \
  -d '{"text":"2 boxes of date cookies and a karak for Ahmed, deliver to Marina","contact":"Ahmed"}'
```

## Layout

```
src/server/
  ziina/          typed client and DTOs from the OpenAPI spec
  orders/         service (links, status, refunds), forward-only state rules, chat handler
  webhooks/       HMAC + address checks, receiver
  reconcile/      the sweep
  parser/         model call with provider switch, zod guard, rule fallback
  mock/           Ziina API stand-in with signed, retried deliveries
  schema.ts       Postgres schema (applied on boot)
src/app/          Next.js pages (story, console, ledger, how it works, settings) and API routes
scripts/          chaos run, parser evaluation
test/             vitest
```

## Roadmap: how it plugs into Ziina next

1. **Real chats.** Read Instagram and WhatsApp Business messages through Meta's APIs, so the draft appears where ZiiBoard already lives.
2. **The real API.** Run the same flow against `api-v2.ziina.com` in test mode, then add the order reference to Ziina's CRM fields (customer name, address) the payment page already collects.
3. **Arabic and mixed-language orders**, measured on real anonymised chats rather than my own test cases.
4. **A scheduled reconciler** (queue worker) with alerting when an order stays unknown, plus a daily statement that matches Ziina payouts to orders.

## Built by

Sudeep B D, software engineer in Bengaluru. At Elocity Technologies I build the payment, webhook, reconciliation and refund paths of a multi-tenant EV charging platform (TypeScript, Postgres, Kafka). [sudeepgowda.tech](https://www.sudeepgowda.tech) · [LinkedIn](https://www.linkedin.com/in/sudeepgowda)

MIT licence.
