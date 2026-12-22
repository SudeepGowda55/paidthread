"use client";

import { useCallback, useEffect, useState } from "react";
import { api } from "@/lib/use-workspace";
import { SendReveal } from "../send-reveal";
import { StitchButton } from "../magnetic";
import { CountUp } from "../count-up";
import { Disclaimer } from "../disclaimer";
import { TLink } from "../transition";

interface LedgerData {
  counts: Record<string, number>;
  outcomes: Record<string, number>;
  webhooks: { id: string; received_at: string; event: string | null; status: string | null; source_ip: string | null; ip_ok: boolean; sig_ok: boolean; outcome: string; ref: string | null }[];
  deliveries: { ref: string; status: string; attempt: number; outcome: string; http_status: number | null; created_at: string }[];
}

type Chaos = typeof import("../../../data/chaos-200.json");

const PROBES = [
  { kind: "forged_signature", title: "Forge a signature", text: "A completed-payment event signed with a guessed secret.", expect: "401, order untouched" },
  { kind: "wrong_ip", title: "Send from a stranger", text: "A correctly signed event from an address Ziina does not use.", expect: "403, order untouched" },
  { kind: "replay", title: "Replay the last event", text: "The last accepted event, signed and sent again, as a retry would.", expect: "200, ignored as duplicate" },
  { kind: "stale", title: "Deliver an old status late", text: "A 'pending' event for a payment that already completed.", expect: "200, ignored as older" },
] as const;

const OUTCOME_TEXT: Record<string, string> = {
  applied: "applied",
  duplicate: "duplicate, ignored",
  stale: "older status, ignored",
  bad_signature: "rejected: bad HMAC",
  ip_blocked: "rejected: unknown address",
  unknown_object: "unknown intent",
  malformed: "malformed",
};

const aed = (fils: number) => `AED ${(fils / 100).toLocaleString("en-AE", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export function Ledger({ chaos }: { chaos: Chaos }) {
  const [data, setData] = useState<LedgerData | null>(null);
  const [results, setResults] = useState<Record<string, string>>({});
  const load = useCallback(async () => setData(await api<LedgerData>("/api/ledger")), []);

  useEffect(() => {
    void load();
    const t = window.setInterval(() => void load(), 2500);
    return () => window.clearInterval(t);
  }, [load]);

  const c = data?.counts ?? {};
  const tiles = [
    { label: "collected", value: c.collected_fils ?? 0, fmt: aed, color: "var(--color-ink)" },
    { label: "paid, signed webhook", value: c.paid_webhook ?? 0, color: "var(--color-jade)" },
    { label: "paid, found by reconciler", value: c.paid_reconciler ?? 0, color: "var(--color-cobalt)" },
    { label: "awaiting payment", value: c.awaiting ?? 0, color: "var(--color-thread)" },
    { label: "failed or expired", value: c.failed ?? 0, color: "var(--color-ink-2)" },
    { label: "refunded", value: c.refunded ?? 0, color: "var(--color-jade)" },
  ];

  return (
    <main className="mx-auto max-w-[1400px] px-5 pb-20 pt-28 md:px-8">
      <p className="label mb-3">Reconciliation · this sandbox</p>
      <SendReveal text="Every payment, proven." className="display max-w-4xl text-6xl md:text-8xl" italic={["proven."]} />
      <p className="mt-5 max-w-2xl text-[var(--color-ink-2)]">
        An order only turns paid on a webhook whose address and HMAC check out, or when the reconciler reads the payment from the API itself. Everything else is logged and refused.
        {(!data || data.webhooks.length === 0) && (
          <>
            {" "}
            Nothing here yet: <TLink href="/console" className="underline decoration-[var(--color-thread)] underline-offset-4">take a payment in the console</TLink> first.
          </>
        )}
      </p>

      <div className="mt-10 grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        {tiles.map((t) => (
          <div key={t.label} className="bubble bubble-in px-4 py-4">
            <CountUp value={t.value} format={t.fmt} className="mono block text-2xl font-medium" />
            <span className="label mt-1 flex items-center gap-1.5">
              <span className="h-1.5 w-1.5 rounded-full" style={{ background: t.color }} />
              {t.label}
            </span>
          </div>
        ))}
      </div>

      <section className="mt-14">
        <h2 className="display text-5xl">Try to break it</h2>
        <p className="mt-2 max-w-2xl text-sm text-[var(--color-ink-2)]">
          Each button sends a real HTTP request to this deployment&apos;s webhook endpoint, aimed at your latest paid order. Replay and late delivery are signed with the real secret: they stand in for Ziina retrying or delivering out of order.
        </p>
        <div className="mt-6 grid gap-3 md:grid-cols-2 xl:grid-cols-4">
          {PROBES.map((p) => (
            <div key={p.kind} className="panel flex flex-col p-4">
              <h3 className="text-base font-semibold">{p.title}</h3>
              <p className="mt-1 flex-1 text-sm text-[var(--color-ink-2)]">{p.text}</p>
              <p className="label mt-3">expected: {p.expect}</p>
              <div className="mt-3 flex items-center gap-3">
                <StitchButton
                  className="!px-3 !py-2 !text-sm"
                  onClick={async () => {
                    setResults((r) => ({ ...r, [p.kind]: "sending…" }));
                    try {
                      const res = await api<{ httpStatus: number; response: { outcome: string } }>("/api/probe", { kind: p.kind });
                      setResults((r) => ({ ...r, [p.kind]: `${res.httpStatus} · ${OUTCOME_TEXT[res.response?.outcome] ?? res.response?.outcome}` }));
                      void load();
                    } catch (e) {
                      setResults((r) => ({ ...r, [p.kind]: (e as Error).message }));
                    }
                  }}
                >
                  Send
                </StitchButton>
                {results[p.kind] && <span className="mono text-sm">{results[p.kind]}</span>}
              </div>
            </div>
          ))}
        </div>
      </section>

      <section className="mt-14 grid gap-5 lg:grid-cols-2">
        <div className="panel overflow-hidden">
          <header className="border-b border-[var(--color-line)] px-5 py-4">
            <h2 className="display text-3xl">What the API tried to send</h2>
            <p className="label mt-1">mock Ziina&apos;s delivery log: first try plus up to three retries</p>
          </header>
          <ul className="max-h-[460px] divide-y divide-[var(--color-line)] overflow-y-auto" data-lenis-prevent>
            {(data?.deliveries ?? []).map((d, i) => (
              <li key={i} className="flex items-center gap-3 px-5 py-2.5 text-sm">
                <span className="mono w-24">{d.ref}</span>
                <span className="mono w-28 text-[var(--color-ink-2)]">{d.status}</span>
                <span className="label w-16">{d.attempt === 1 ? "first try" : `retry ${d.attempt - 1}`}</span>
                <span className="chip ml-auto" style={d.outcome === "delivered" ? { background: "#e3f6ee", color: "var(--color-jade)" } : { background: "#ffe9ee", color: "var(--color-thread)" }}>
                  {d.outcome === "lost_in_transit" ? "lost in transit" : d.outcome}
                  {d.http_status ? ` ${d.http_status}` : ""}
                </span>
              </li>
            ))}
            {data && data.deliveries.length === 0 && <li className="px-5 py-6 text-sm text-[var(--color-mute)]">No deliveries yet.</li>}
          </ul>
        </div>
        <div className="panel overflow-hidden">
          <header className="border-b border-[var(--color-line)] px-5 py-4">
            <h2 className="display text-3xl">What the backend received</h2>
            <p className="label mt-1">log of every request to /api/webhooks/ziina, until you reset the sandbox</p>
          </header>
          <ul className="max-h-[460px] divide-y divide-[var(--color-line)] overflow-y-auto" data-lenis-prevent>
            {(data?.webhooks ?? []).map((w) => (
              <li key={w.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-5 py-2.5 text-sm">
                <span className="mono w-24">{w.ref ?? "refund"}</span>
                <span className="mono w-28 text-[var(--color-ink-2)]">{w.status}</span>
                <span className="label" style={{ color: w.ip_ok ? undefined : "var(--color-thread)" }}>{w.source_ip} {w.ip_ok ? "✓" : "✗"}</span>
                <span className="label" style={{ color: w.sig_ok ? undefined : "var(--color-thread)" }}>HMAC {w.sig_ok ? "✓" : "✗"}</span>
                <span className="chip ml-auto" style={w.outcome === "applied" ? { background: "#e3f6ee", color: "var(--color-jade)" } : /bad|ip_/.test(w.outcome) ? { background: "#ffe9ee", color: "var(--color-thread)" } : { background: "#eceef5", color: "var(--color-ink-2)" }}>
                  {OUTCOME_TEXT[w.outcome] ?? w.outcome}
                </span>
              </li>
            ))}
            {data && data.webhooks.length === 0 && <li className="px-5 py-6 text-sm text-[var(--color-mute)]">No webhooks yet.</li>}
          </ul>
        </div>
      </section>

      <section className="mt-14">
        <h2 className="display text-5xl">Chaos run</h2>
        <p className="mt-2 max-w-3xl text-sm text-[var(--color-ink-2)]">
          {chaos.orders} orders through the real routes against the mock. The link button was pressed three times at once for every order; {chaos.injected.lost_all_webhooks} payments lost every webhook, {chaos.injected.duplicated} got
          each webhook twice, {chaos.injected.late_old_status} got an old status late and {chaos.injected.declined} cards were declined. Then each order was compared with the mock&apos;s own record (<code className="mono">scripts/chaos.ts</code>).
        </p>
        <div className="mt-6 grid grid-cols-2 gap-3 md:grid-cols-4">
          {[
            [`${chaos.matches_ground_truth} / ${chaos.orders}`, "orders match the payment record"],
            [String(chaos.marked_paid_wrongly), "marked paid wrongly"],
            [`${chaos.orders} from ${chaos.link_clicks}`, "payment intents from racing clicks"],
            [`${chaos.lost_webhook_settle_seconds.p50?.toFixed(0)} s`, `median time to settle a lost webhook (threshold ${chaos.reconcile_after_seconds} s)`],
          ].map(([v, l]) => (
            <div key={l} className="bubble bubble-in px-4 py-4">
              <span className="mono block text-2xl font-medium">{v}</span>
              <span className="label mt-1 block">{l}</span>
            </div>
          ))}
        </div>
        <p className="label mt-3">Mock API on one machine, not Ziina&apos;s production network. The reconciler threshold is short for the demo; production would wait longer.</p>
      </section>
      <Disclaimer className="mt-16 max-w-3xl" />
    </main>
  );
}
