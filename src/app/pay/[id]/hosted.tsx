"use client";

import { useCallback, useEffect, useState } from "react";
import type { PaymentIntentDto } from "@/server/ziina/types";

/**
 * Stand-in for Ziina's hosted payment page, served by the mock. Deliberately plain and unbranded.
 * The "network fault" switch makes the mock lose every webhook for this payment, to show the reconciler at work.
 */
export function HostedPayment({ id }: { id: string }) {
  const [intent, setIntent] = useState<PaymentIntentDto | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [drop, setDrop] = useState(false);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const res = await fetch(`/api/mock-ziina/_hosted/${id}`, { cache: "no-store" });
    const data = await res.json();
    if (!res.ok) throw new Error(data.message);
    setIntent(data);
    return data as PaymentIntentDto;
  }, [id]);

  useEffect(() => {
    load().catch((e) => setError(e.message));
  }, [load]);

  useEffect(() => {
    if (intent?.status !== "pending") return;
    const t = window.setInterval(() => void load(), 500);
    return () => window.clearInterval(t);
  }, [intent?.status, load]);

  useEffect(() => {
    if (intent?.status !== "completed" || !intent.success_url) return;
    const embedded = new URLSearchParams(window.location.search).has("embedded");
    if (embedded) return;
    const target = intent.success_url.replace("{PAYMENT_INTENT_ID}", intent.id);
    if (!URL.canParse(target) || new URL(target).origin !== window.location.origin) return;
    const t = window.setTimeout(() => window.location.assign(target), 1400);
    return () => window.clearTimeout(t);
  }, [intent]);

  const act = async (outcome: "success" | "decline") => {
    setBusy(true);
    setError(null);
    try {
      await fetch(`/api/mock-ziina/_hosted/${id}/network`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ drop }) });
      const res = await fetch(`/api/mock-ziina/_hosted/${id}/pay`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ outcome }) });
      const data = await res.json();
      if (!res.ok) throw new Error(data.message);
      setIntent(data);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const amount = intent ? `${intent.currency_code} ${(intent.amount / 100).toFixed(2)}` : "…";
  const done = intent?.status === "completed";

  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col bg-white px-5 pb-6 pt-6 font-sans text-[#15131f]" style={{ cursor: "auto" }}>
      <div className="mb-5 rounded-lg bg-[#f4f4f6] px-3 py-2 text-[11px] leading-snug text-[#5c5a6b]">
        Test payment page from the Ziina API mock. It stands in for Ziina&apos;s hosted page; no card is charged.
      </div>
      {error && !intent && <p className="text-sm text-red-600">{error}</p>}
      {intent && (
        <>
          <p className="text-sm text-[#5c5a6b]">{intent.message}</p>
          <p className="mt-1 text-4xl font-semibold tracking-tight">{amount}</p>
          {done ? (
            <div className="mt-10 flex flex-col items-center gap-3 text-center">
              <div className="grid h-16 w-16 place-items-center rounded-full bg-[#e8f7ef] text-3xl text-[#0b9a6b]">✓</div>
              <p className="text-lg font-semibold">Payment complete</p>
              <p className="text-sm text-[#5c5a6b]">Visa ·· 4242 · test mode</p>
            </div>
          ) : intent.status === "pending" ? (
            <div className="mt-10 text-center text-sm text-[#5c5a6b]">Processing…</div>
          ) : intent.status === "canceled" ? (
            <div className="mt-10 text-center text-sm text-[#5c5a6b]">This payment link has expired.</div>
          ) : intent.status === "failed" ? (
            <p className="mt-10 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{intent.latest_error?.message ?? "Payment failed"}. No money was taken.</p>
          ) : (
            <form
              className="mt-6 flex flex-col gap-3"
              onSubmit={(e) => {
                e.preventDefault();
                void act("success");
              }}
            >
              <Field label="Card number" value="4242 4242 4242 4242" />
              <div className="grid grid-cols-2 gap-3">
                <Field label="Expiry" value="12 / 30" />
                <Field label="CVC" value="123" />
              </div>
              <p className="text-[11px] text-[#5c5a6b]">Test card from docs.ziina.com/test-cards</p>
              <button disabled={busy} className="mt-2 rounded-xl bg-[#15131f] py-3.5 text-[15px] font-semibold text-white disabled:opacity-50">
                {busy ? "Paying…" : `Pay ${amount}`}
              </button>
              <button type="button" disabled={busy} onClick={() => act("decline")} className="rounded-xl border border-[#d9d8e0] py-3 text-sm text-[#3b3858] disabled:opacity-50">
                Simulate a declined card
              </button>
              <label className="mt-3 flex items-start gap-2.5 rounded-xl border border-dashed border-[#c7c6d3] p-3 text-[12px] leading-snug text-[#3b3858]">
                <input type="checkbox" checked={drop} onChange={(e) => setDrop(e.target.checked)} className="mt-0.5 accent-[#2442ff]" />
                <span>
                  <b>Demo control: network fault.</b> The mock loses every webhook for this payment (the first try and all three retries), so the merchant only finds out through the reconciler.
                </span>
              </label>
            </form>
          )}
        </>
      )}
    </main>
  );
}

function Field({ label, value }: { label: string; value: string }) {
  return (
    <label className="flex flex-col gap-1 text-[12px] text-[#5c5a6b]">
      {label}
      <input readOnly value={value} className="rounded-xl border border-[#d9d8e0] px-3 py-3 font-mono text-[15px] text-[#15131f]" />
    </label>
  );
}
