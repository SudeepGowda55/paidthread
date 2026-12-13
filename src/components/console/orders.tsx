"use client";

import { useEffect, useState } from "react";
import { api, type OrderRow } from "@/lib/use-workspace";
import { StitchButton } from "../magnetic";

const aed = (fils: number) => `AED ${(fils / 100).toFixed(2)}`;
const LABEL: Record<string, string> = {
  draft: "draft",
  awaiting_payment: "awaiting payment",
  paid: "paid",
  failed: "failed",
  expired: "expired",
  refund_pending: "refund pending",
  refunded: "refunded",
  refund_failed: "refund failed",
};

function useNow() {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);
  return now;
}

export function OrdersTable({ orders, flash, reconcileAfter, onOpen, onChange }: { orders: OrderRow[]; flash: Record<string, number>; reconcileAfter: number; onOpen: (url: string) => void; onChange: () => Promise<unknown> }) {
  const now = useNow();
  const paid = orders.filter((o) => ["paid", "refund_pending", "refunded"].includes(o.status));
  const byReconciler = paid.filter((o) => o.paid_via === "reconciler").length;
  const total = paid.filter((o) => o.status === "paid").reduce((s, o) => s + o.amount_fils, 0);

  return (
    <section className="panel flex min-h-[420px] flex-col overflow-hidden" aria-label="Orders">
      <header className="flex flex-wrap items-baseline gap-x-6 gap-y-1 border-b border-[var(--color-line)] px-5 py-4">
        <h2 className="display text-3xl">Orders</h2>
        <Stat label="collected" value={aed(total)} />
        <Stat label="paid by webhook" value={String(paid.length - byReconciler)} />
        <Stat label="paid by reconciler" value={String(byReconciler)} accent="var(--color-cobalt)" />
      </header>
      {orders.length === 0 ? (
        <div className="grid flex-1 place-items-center p-10 text-center">
          <p className="max-w-xs text-sm text-[var(--color-mute)]">No orders yet. Send a customer message in the chat, or tap one of the sample messages under it.</p>
        </div>
      ) : (
        <div className="flex-1 overflow-x-auto" data-lenis-prevent>
          <table className="w-full min-w-[520px] text-sm">
            <thead>
              <tr className="label text-left">
                <th className="px-5 py-2 font-normal">Order</th>
                <th className="px-2 py-2 font-normal">Items</th>
                <th className="px-2 py-2 text-right font-normal">Amount</th>
                <th className="px-2 py-2 font-normal">Status</th>
                <th className="px-5 py-2" />
              </tr>
            </thead>
            <tbody>
              {orders.map((o) => {
                const waited = Math.floor((now - new Date(o.updated_at).getTime()) / 1000);
                const fresh = flash[o.id] && now - flash[o.id] < 2500;
                return (
                  <tr key={o.id} className={`border-t border-[var(--color-line)] align-top transition-colors ${fresh ? "bg-[#fff6dc]" : ""}`}>
                    <td className="px-5 py-3">
                      <div className="mono font-medium">{o.ref}</div>
                      <div className="text-[var(--color-ink-2)]">{o.customer_name}</div>
                    </td>
                    <td className="max-w-[200px] px-2 py-3 text-[0.82rem] leading-snug text-[var(--color-ink-2)]">{o.items.map((i) => `${i.qty}× ${i.name}`).join(", ")}</td>
                    <td className="mono px-2 py-3 text-right">{aed(o.amount_fils)}</td>
                    <td className="px-2 py-3">
                      <span className={`chip chip-${o.status} ${fresh && o.status === "paid" ? "flash-gold" : ""}`}>{LABEL[o.status] ?? o.status}</span>
                      {o.status === "awaiting_payment" && (
                        <div className="label mt-1">
                          {o.payment_status === "pending" ? "processing" : "no payment yet"} · {waited}s
                          {waited < reconcileAfter ? ` · check in ${reconcileAfter - waited}s` : " · checking Ziina"}
                        </div>
                      )}
                      {o.link_state === "unknown" && <div className="label mt-1 text-[var(--color-thread)]">link status unknown</div>}
                      <div className="mt-1">
                      {o.paid_via === "webhook" && <span className="chip" style={{ background: "#e3f6ee", color: "var(--color-jade)" }}>signed webhook</span>}
                      {o.paid_via === "reconciler" && <span className="chip" style={{ background: "#e7ebff", color: "var(--color-cobalt)" }}>reconciler</span>}
                      </div>
                      {o.card_last_four && <div className="label mt-1">{o.card_brand} ·· {o.card_last_four}</div>}
                    </td>
                    <td className="py-3 pl-2 pr-4 text-right">
                      {o.status === "awaiting_payment" && o.redirect_url && (
                        <StitchButton variant="light" className="!px-3 !py-1.5 !text-xs" onClick={() => onOpen(o.redirect_url!)}>
                          Open as customer
                        </StitchButton>
                      )}
                      {o.status === "paid" && <RefundButton id={o.id} onChange={onChange} />}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

function Stat({ label, value, accent }: { label: string; value: string; accent?: string }) {
  return (
    <span className="flex items-baseline gap-1.5">
      <b className="mono text-base" style={{ color: accent }}>{value}</b>
      <span className="label">{label}</span>
    </span>
  );
}

function RefundButton({ id, onChange }: { id: string; onChange: () => Promise<unknown> }) {
  const [busy, setBusy] = useState(false);
  return (
    <StitchButton
      variant="light"
      className="!px-3 !py-1.5 !text-xs"
      disabled={busy}
      onClick={async () => {
        setBusy(true);
        try {
          await api(`/api/orders/${id}/refund`, {});
          await onChange();
        } finally {
          setBusy(false);
        }
      }}
    >
      {busy ? "Refunding…" : "Refund"}
    </StitchButton>
  );
}
