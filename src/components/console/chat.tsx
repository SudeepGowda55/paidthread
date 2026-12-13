"use client";

import { useEffect, useRef, useState } from "react";
import { api, type MessageRow, type OrderRow } from "@/lib/use-workspace";
import { Ticks } from "../transition";
import { StitchButton } from "../magnetic";

const SAMPLES = [
  "Hi! 2 boxes of date cookies and a karak for Ahmed, deliver to Marina please",
  "Can I get one kunafa cheesecake and 3 karak? I'll pick up at 6",
  "Do you still have the rose cake? If not, a saffron milk cake for Mariam's birthday, deliver to JLT",
];

const aed = (fils: number) => `AED ${(fils / 100).toFixed(2)}`;
const time = (iso: string) => new Date(iso).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });

export function ChatPanel({ messages, orders, onOpenLink, onChange }: { messages: MessageRow[]; orders: OrderRow[]; onOpenLink: (url: string) => void; onChange: () => Promise<unknown> }) {
  const [text, setText] = useState("");
  const [contact, setContact] = useState("Ahmed");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const scroller = useRef<HTMLDivElement>(null);

  useEffect(() => {
    scroller.current?.scrollTo({ top: scroller.current.scrollHeight, behavior: "smooth" });
  }, [messages.length, busy]);

  const send = async (body: string) => {
    if (!body.trim() || busy) return;
    setBusy(true);
    setError(null);
    setText("");
    try {
      await api("/api/chat", { text: body, contact });
      await onChange();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="panel flex h-[min(78vh,760px)] flex-col overflow-hidden" aria-label="Simulated customer chat">
      <header className="flex items-center gap-3 border-b border-[var(--color-line)] px-4 py-3">
        <div className="grid h-10 w-10 place-items-center rounded-full bg-[var(--color-pearl-2)] font-semibold text-[var(--color-ink-2)]">{contact.slice(0, 1).toUpperCase()}</div>
        <div className="min-w-0 flex-1">
          <label className="label block" htmlFor="contact">Customer chat (simulated)</label>
          <input id="contact" value={contact} onChange={(e) => setContact(e.target.value.slice(0, 40))} className="w-full bg-transparent text-[0.95rem] font-semibold outline-none" />
        </div>
        <span className="label">you type as the customer</span>
      </header>

      <div ref={scroller} data-lenis-prevent className="flex-1 space-y-3 overflow-y-auto px-4 py-4" style={{ background: "linear-gradient(180deg, rgba(238,240,245,.6), rgba(255,255,255,.4))" }}>
        {messages.map((m) => (
          <Message key={m.id} m={m} order={orders.find((o) => o.id === m.order_id)} onOpenLink={onOpenLink} onChange={onChange} />
        ))}
        {busy && (
          <div className="flex items-center gap-2">
            <div className="bubble flex gap-1 px-3 py-2.5">
              {[0, 1, 2].map((i) => (
                <span key={i} className="typing-dot block h-1.5 w-1.5 rounded-full bg-[var(--color-ink-2)]" />
              ))}
            </div>
            <span className="label">reading the order…</span>
          </div>
        )}
      </div>

      <div className="border-t border-[var(--color-line)] p-3">
        <div className="mb-2 flex gap-2 overflow-x-auto pb-1" data-lenis-prevent>
          {SAMPLES.map((s) => (
            <button key={s} onClick={() => send(s)} disabled={busy} className="shrink-0 rounded-[10px] border border-[var(--color-line)] bg-white px-2.5 py-1.5 text-left text-xs text-[var(--color-ink-2)] hover:border-[var(--color-thread)] disabled:opacity-50">
              {s.length > 46 ? `${s.slice(0, 46)}…` : s}
            </button>
          ))}
        </div>
        <form
          className="flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            void send(text);
          }}
        >
          <input
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder={`Message from ${contact}…`}
            aria-label="Customer message"
            className="min-w-0 flex-1 rounded-[12px] border border-[var(--color-line)] bg-white px-3 py-2.5 text-sm outline-none focus:border-[var(--color-ink)]"
          />
          <StitchButton type="submit" disabled={busy || !text.trim()} className="!px-4 !py-2.5">
            Send
          </StitchButton>
        </form>
        {error && <p className="mt-2 text-xs text-[var(--color-thread)]">{error}</p>}
      </div>
    </section>
  );
}

function Message({ m, order, onOpenLink, onChange }: { m: MessageRow; order?: OrderRow; onOpenLink: (url: string) => void; onChange: () => Promise<unknown> }) {
  if (m.author === "system") {
    const paid = /paid/.test(m.body);
    return (
      <p className={`mx-auto max-w-[90%] rounded-[10px] px-3 py-1.5 text-center text-xs ${paid ? "bg-[#fff2cc] font-medium text-[#6d4800]" : "text-[var(--color-mute)]"}`}>{m.body}</p>
    );
  }
  if (m.author === "assistant") return <AssistantCard m={m} order={order} onChange={onChange} />;
  const out = m.author === "merchant";
  const link = typeof m.meta?.url === "string" ? m.meta.url : null;
  return (
    <div className={`flex ${out ? "justify-end" : "justify-start"}`}>
      <div className={`bubble max-w-[85%] px-3.5 py-2.5 text-[0.9rem] leading-snug ${out ? "bubble-out" : "bubble-in"}`}>
        {link ? (
          <>
            {m.body.split(link)[0]}
            <button onClick={() => onOpenLink(link)} className="mt-1.5 block w-full rounded-[12px] bg-white/10 px-3 py-2 text-left hover:bg-white/15">
              <span className="block text-[0.7rem] uppercase tracking-wide text-white/60">Ziina payment link · test mode</span>
              <span className="block font-semibold">Pay {aed(Number(m.meta?.amount_fils ?? 0))}</span>
              <span className="mono block truncate text-[0.7rem] text-white/60">{link.replace(/^https?:\/\//, "")}</span>
            </button>
          </>
        ) : (
          m.body
        )}
        <span className={`mt-1 flex items-center justify-end gap-1 text-[0.65rem] ${out ? "text-white/60" : "text-[var(--color-mute)]"}`}>
          {time(m.created_at)}
          {out && <Ticks delivered read={order?.status === "paid" || order?.status === "refunded"} />}
        </span>
      </div>
    </div>
  );
}

function AssistantCard({ m, order, onChange }: { m: MessageRow; order?: OrderRow; onChange: () => Promise<unknown> }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const parser = String(m.meta?.parser ?? "");
  const problems = (m.meta?.problems as string[] | undefined) ?? [];
  if (m.meta?.kind !== "draft" || !order) {
    return (
      <div className="mx-auto max-w-[92%] rounded-[14px] border border-dashed border-[var(--color-line)] bg-white/70 px-3 py-2 text-xs text-[var(--color-ink-2)]">
        <span className="label mr-1">assistant</span>
        {m.body}
      </div>
    );
  }
  return (
    <div className="mx-auto w-[94%] rounded-[16px] border border-[var(--color-line)] bg-white p-3 shadow-[0_14px_30px_-22px_rgba(14,11,38,.5)]">
      <div className="mb-2 flex items-center gap-2">
        <span className="label">assistant · draft {order.ref}</span>
        <span className="label ml-auto">{parser === "rules" ? "rule parser" : parser.split(":")[1] ?? parser}</span>
      </div>
      <p className="mb-2 text-sm font-semibold">For {order.customer_name}</p>
      <ul className="mb-2 space-y-1 text-sm">
        {order.items.map((i) => (
          <li key={i.product_id} className="flex gap-2">
            <span className="mono w-6 text-[var(--color-mute)]">{i.qty}×</span>
            <span className="flex-1">{i.name}</span>
            <span className="mono">{aed(i.line_fils)}</span>
          </li>
        ))}
        {order.delivery_fils > 0 && (
          <li className="flex gap-2 text-[var(--color-ink-2)]">
            <span className="w-6" />
            <span className="flex-1">Delivery{order.notes ? ` · ${order.notes}` : ""}</span>
            <span className="mono">{aed(order.delivery_fils)}</span>
          </li>
        )}
      </ul>
      {problems.length > 0 && <p className="mb-2 rounded-[8px] bg-[#ffe9ee] px-2 py-1 text-xs text-[var(--color-thread)]">{problems.join(" · ")}</p>}
      <div className="flex items-center gap-3 border-t border-dashed border-[var(--color-line)] pt-2">
        <span className="flex flex-col">
          <span className="text-sm">
            Total <b className="mono">{aed(order.amount_fils)}</b>
          </span>
          <span className="label">priced from the menu, not by the model</span>
        </span>
        <div className="ml-auto">
          {order.status === "draft" ? (
            <StitchButton
              className="!px-3 !py-2 !text-sm"
              disabled={busy}
              onClick={async () => {
                setBusy(true);
                setError(null);
                try {
                  await api(`/api/orders/${order.id}/link`, {});
                  await onChange();
                } catch (e) {
                  setError((e as Error).message);
                } finally {
                  setBusy(false);
                }
              }}
            >
              {busy ? "Creating…" : "Send Ziina link"}
            </StitchButton>
          ) : (
            <span className={`chip chip-${order.status}`}>{order.status.replace("_", " ")}</span>
          )}
        </div>
      </div>
      {error && <p className="mt-2 text-xs text-[var(--color-thread)]">{error}</p>}
    </div>
  );
}
