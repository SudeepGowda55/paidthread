import { pageMeta } from "@/lib/site";
import { config } from "@/server/config";
import { llmInfo } from "@/server/parser/llm";
import { SendReveal } from "@/components/send-reveal";
import { Disclaimer } from "@/components/disclaimer";

export const dynamic = "force-dynamic";

export const metadata = pageMeta(
  "/settings",
  "Settings",
  "Which Ziina API this deployment talks to, where Ziina should send webhooks, which addresses are allowed, and how to switch from the bundled mock to the real API.",
);

export default function SettingsPage() {
  const c = config();
  const llm = llmInfo();
  const rows: [string, React.ReactNode][] = [
    ["Ziina API", c.mode === "mock" ? "Bundled mock (follows the public OpenAPI spec)" : "Live Ziina API"],
    ["Base URL", <code key="b" className="mono break-all">{c.ziinaBaseUrl}</code>],
    ["Test mode", c.testMode ? "On: payment intents are created with test: true" : "Off"],
    ["Webhook URL", <code key="w" className="mono break-all">{c.publicUrl}/api/webhooks/ziina</code>],
    ["Webhook secret", process.env.ZIINA_WEBHOOK_SECRET ? "Set (stored as an encrypted environment variable, never shown)" : "Using the local development default"],
    ["Webhook registration", "POST /webhook {url, secret} once per server start; Ziina keeps one URL per account"],
    ["Allowed source addresses", <span key="ip" className="mono">{c.allowedIps.join(", ")}</span>],
    ["Address check", c.mode === "mock" ? "Simulated: the mock states which Ziina address it stands in for. With the live API the real X-Forwarded-For address is checked." : "Enforced on X-Forwarded-For"],
    ["Reconciler", `Asks Ziina about any order that has waited ${c.reconcileAfterSeconds} s without news (short for the demo)`],
    ["Order parser", llm ? `${llm.provider} · ${llm.model}, rate limited per address, rule-based fallback` : "Rule-based (no model key set)"],
  ];
  return (
    <main className="mx-auto max-w-[1100px] px-5 pb-20 pt-28 md:px-8">
      <p className="label mb-3">Settings · read from the environment</p>
      <SendReveal text="No code changes to go live." className="display text-6xl md:text-7xl" italic={["live."]} />
      <dl className="panel mt-10 divide-y divide-[var(--color-line)]">
        {rows.map(([k, v]) => (
          <div key={k} className="grid gap-1 px-5 py-4 md:grid-cols-[240px_1fr]">
            <dt className="label pt-0.5">{k}</dt>
            <dd className="text-[0.95rem]">{v}</dd>
          </div>
        ))}
      </dl>
      <section className="mt-12">
        <h2 className="display text-4xl">Switching to the real Ziina API</h2>
        <pre className="panel mono mt-4 overflow-x-auto p-5 text-sm leading-relaxed" data-lenis-prevent>{`ZIINA_BASE_URL=https://api-v2.ziina.com/api
ZIINA_TOKEN=<token with write_payment_intents, write_refunds, write_webhooks>
ZIINA_WEBHOOK_SECRET=<random string>
ZIINA_TEST_MODE=true`}</pre>
        <p className="mt-3 max-w-2xl text-sm text-[var(--color-ink-2)]">
          Nothing else changes: the backend only reaches the mock over HTTP, with the same paths and bodies as Ziina&apos;s API, so the same code calls Ziina once the base URL, token and webhook secret are set. I have not run it against the real API (that needs a Ziina business account).
        </p>
      </section>
      <Disclaimer className="mt-16 max-w-3xl" />
    </main>
  );
}
