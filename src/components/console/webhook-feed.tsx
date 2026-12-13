"use client";

import type { WebhookRow } from "@/lib/use-workspace";

const OUTCOME: Record<string, { text: string; color: string; bg: string }> = {
  applied: { text: "applied", color: "var(--color-jade)", bg: "#e3f6ee" },
  duplicate: { text: "duplicate, ignored", color: "var(--color-ink-2)", bg: "#eceef5" },
  stale: { text: "older status, ignored", color: "var(--color-ink-2)", bg: "#eceef5" },
  bad_signature: { text: "bad signature, 401", color: "var(--color-thread)", bg: "#ffe9ee" },
  ip_blocked: { text: "unknown address, 403", color: "var(--color-thread)", bg: "#ffe9ee" },
  unknown_object: { text: "unknown intent", color: "var(--color-ink-2)", bg: "#eceef5" },
  malformed: { text: "malformed, 400", color: "var(--color-thread)", bg: "#ffe9ee" },
};

export function WebhookFeed({ webhooks, lastSweep, compact = false }: { webhooks: WebhookRow[]; lastSweep: { started_at: string; checked: number; fixed: number } | null; compact?: boolean }) {
  return (
    <section className="panel overflow-hidden" aria-label="Webhook feed">
      <header className="flex items-baseline gap-3 border-b border-[var(--color-line)] px-4 py-3">
        <h2 className="display text-2xl">Webhooks</h2>
        <span className="label ml-auto">
          {lastSweep ? `reconciler: last ran ${new Date(lastSweep.started_at).toLocaleTimeString("en-GB")}, fixed ${lastSweep.fixed}` : "reconciler idle"}
        </span>
      </header>
      <ul className={`divide-y divide-[var(--color-line)] overflow-y-auto ${compact ? "max-h-[220px]" : "max-h-[620px]"}`} data-lenis-prevent>
        {webhooks.length === 0 && <li className="px-4 py-6 text-sm text-[var(--color-mute)]">Nothing yet. Every request to the webhook endpoint lands here, accepted or not.</li>}
        {webhooks.map((w) => {
          const o = OUTCOME[w.outcome] ?? OUTCOME.malformed;
          return (
            <li key={w.id} className="px-4 py-2.5 text-xs">
              <div className="flex items-center gap-2">
                <span className="mono text-[var(--color-ink)]">{w.event?.replace(".status.updated", "") ?? "?"} → {w.status ?? "?"}</span>
                <span className="chip ml-auto" style={{ color: o.color, background: o.bg }}>{o.text}</span>
              </div>
              <div className="label mt-1 flex gap-3">
                <span>{new Date(w.received_at).toLocaleTimeString("en-GB")}</span>
                <span style={{ color: w.ip_ok ? undefined : "var(--color-thread)" }}>from {w.source_ip ?? "?"} {w.ip_ok ? "✓" : "✗"}</span>
                <span style={{ color: w.sig_ok ? undefined : "var(--color-thread)" }}>HMAC {w.sig_ok ? "✓" : "✗"}</span>
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
