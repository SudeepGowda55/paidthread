import { pageMeta } from "@/lib/site";
import { SendReveal } from "@/components/send-reveal";
import { Disclaimer } from "@/components/disclaimer";
import { FlowDiagram } from "@/components/how/flow-diagram";
import { RetryLadder } from "@/components/how/retry-ladder";
import parserEval from "../../../../data/parser-eval.json";

export const metadata = pageMeta(
  "/how",
  "How it works",
  "The architecture behind Paid Thread: model-read orders priced from the menu, one payment intent per order, signed webhooks, forward-only statuses, an outbox and a reconciler.",
);

const DECISIONS: [string, string][] = [
  ["Prices never come from the model", "The model returns product ids and quantities only. The server checks every id against the menu, drops sold-out items, and prices from the products table in fils."],
  ["One payment intent per order", "Ziina's create call takes no idempotency key, so the order row is the lock: SELECT … FOR UPDATE, mark it \"creating\", call Ziina, store the intent. Later clicks get the stored link. A call that times out leaves the order \"unknown\" rather than quietly creating a second link."],
  ["Checks before trust", "The webhook route reads the raw body, checks the source address against Ziina's four published IPs and the X-Hmac-Signature with a constant-time compare. Nothing in the body changes an order until both pass; rejected requests are parsed only to log them."],
  ["Statuses only move forward", "Ziina's events have no id or sequence number and failed deliveries are retried, so repeats and late arrivals happen. A status is applied only if it ranks above the current one; terminal statuses never change. The route still answers 200 so Ziina stops retrying."],
  ["A reconciler, not hope", "Ziina retries a webhook three times. Any order that has waited past the threshold is read straight from GET /payment_intent/{id}. FOR UPDATE SKIP LOCKED and an advisory lock let several sweeps run without polling an order twice."],
  ["Refund ids made once", "The refund row and its UUID are written before the call; a retry sends the same id, so a repeat can be recognised as the same refund (the mock does this; Ziina's docs only ask for a client-generated UUID)."],
  ["Outbox for the live view", "Each change writes an events row in the same transaction. The console tails it over server-sent events and resumes with Last-Event-ID, so it works across serverless instances."],
];

const LIMITS = [
  "It runs against a mock of Ziina's API, built from the public OpenAPI spec. I have not run it against the real API, which needs a Ziina business account.",
  "The chat is simulated. A real build would read Instagram or WhatsApp Business messages through Meta's APIs.",
  "On the mock, the address check uses the address the mock says it stands in for; with the live API it reads X-Forwarded-For.",
  "The reconciler runs while a console with a waiting order is open; a GET endpoint is ready for a cron. In production it would be a scheduled worker.",
  "If Ziina's create call times out, the order is marked \"unknown\" for a person to check, because the API has no way to look up an intent by a client key.",
];

const API = `POST /api/chat                  {text, contact}        customer message -> parsed, priced draft
POST /api/orders                {customer_name, items, delivery}   draft without the chat
GET  /api/orders                                       this sandbox's orders
POST /api/orders/:id/link                              create (or return) the Ziina payment link
POST /api/orders/:id/refund                            full refund, idempotent
POST /api/webhooks/ziina        raw Ziina event        IP + HMAC checked, forward-only apply
POST /api/reconcile                                    sweep orders whose webhook never came
GET  /api/events                                       server-sent events (Last-Event-ID)
GET  /api/ledger                                       counts, webhook log, delivery log
POST /api/probe                 {kind}                 forged_signature | wrong_ip | replay | stale

Mock Ziina (same paths and bodies as api-v2.ziina.com/api):
POST /api/mock-ziina/payment_intent   GET /api/mock-ziina/payment_intent/:id
POST /api/mock-ziina/refund           GET /api/mock-ziina/refund/:id
POST /api/mock-ziina/webhook          DELETE /api/mock-ziina/webhook`;

export default function HowPage() {
  const models = Object.entries(parserEval).filter(([k]) => k.startsWith("model"));
  return (
    <main className="mx-auto max-w-[1200px] px-5 pb-20 pt-28 md:px-8">
      <p className="label mb-3">How it works</p>
      <SendReveal text="Stitched end to end." className="display max-w-4xl text-6xl md:text-8xl" italic={["end"]} />
      <p className="mt-5 max-w-2xl text-[var(--color-ink-2)]">
        A Next.js app on Vercel with Postgres. The backend talks to Ziina&apos;s API over HTTP; with no Ziina token it talks to a bundled mock that follows Ziina&apos;s published OpenAPI spec, so the same code would call the real API once the base URL and token change.
      </p>

      <section className="mt-12">
        <FlowDiagram />
      </section>

      <section className="mt-20">
        <h2 className="display text-5xl">When the webhook never comes</h2>
        <p className="mt-2 max-w-2xl text-sm text-[var(--color-ink-2)]">Scroll to run it. Ziina retries a failed delivery three times and then stops; without a reconciler the order would stay unpaid forever, even though the customer paid.</p>
        <div className="mt-6">
          <RetryLadder />
        </div>
      </section>

      <section className="mt-20">
        <h2 className="display text-5xl">Decisions</h2>
        <div className="mt-6 grid gap-3 md:grid-cols-2">
          {DECISIONS.map(([t, d]) => (
            <div key={t} className="panel p-5">
              <h3 className="font-semibold">{t}</h3>
              <p className="mt-1.5 text-sm leading-relaxed text-[var(--color-ink-2)]">{d}</p>
            </div>
          ))}
          <div className="panel p-5">
            <h3 className="font-semibold">Parser, measured</h3>
            <p className="mt-1.5 text-sm leading-relaxed text-[var(--color-ink-2)]">
              On 30 chat orders with planted answers (exact items, quantities and delivery): {models.map(([k, v]) => `${k.replace("model (groq:", "").replace(")", "")} ${v.right} / 30`).join(", ")}; the rule-based fallback got {parserEval.rules.right} / 30. The second model takes over when the first hits Groq&apos;s free-tier limits. I wrote the cases, so read these as a smoke test, not a benchmark.
            </p>
          </div>
        </div>
      </section>

      <section className="mt-20">
        <h2 className="display text-5xl">API</h2>
        <pre className="panel mono mt-6 overflow-x-auto p-5 text-[0.8rem] leading-relaxed" data-lenis-prevent>{API}</pre>
      </section>

      <section className="mt-20">
        <h2 className="display text-5xl">Honest limits</h2>
        <ul className="mt-6 space-y-3">
          {LIMITS.map((l) => (
            <li key={l} className="flex gap-3 text-[var(--color-ink-2)]">
              <span className="mt-2 h-1.5 w-3 shrink-0 rounded-full bg-[var(--color-thread)]" />
              {l}
            </li>
          ))}
        </ul>
      </section>
      <Disclaimer className="mt-16 max-w-3xl" />
    </main>
  );
}
