"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { workspaceState } from "@/server/state";

export type WorkspaceState = Awaited<ReturnType<typeof workspaceState>>;
export type OrderRow = WorkspaceState["orders"][number];
export type MessageRow = { id: string; author: "customer" | "merchant" | "assistant" | "system"; body: string; order_id: string | null; meta: Record<string, unknown> | null; created_at: string };
export type WebhookRow = { id: string; received_at: string; event: string | null; object_id: string | null; status: string | null; source_ip: string | null; ip_ok: boolean; sig_ok: boolean; outcome: string };

export async function api<T = unknown>(path: string, body?: unknown): Promise<T> {
  const res = await fetch(path, {
    method: body === undefined ? "GET" : "POST",
    headers: body === undefined ? undefined : { "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
    cache: "no-store",
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error((data as { message?: string }).message ?? `HTTP ${res.status}`);
  return data as T;
}

/**
 * Loads this visitor's workspace, then follows the server-sent event stream and refetches on every change.
 * While any order is waiting for payment it also nudges the reconciler, which throttles itself server-side.
 */
export function useWorkspace() {
  const [state, setState] = useState<WorkspaceState | null>(null);
  const [flash, setFlash] = useState<Record<string, number>>({});
  const [live, setLive] = useState(false);
  const prev = useRef<Map<string, string>>(new Map());
  const timer = useRef<number | undefined>(undefined);

  const refresh = useCallback(async () => {
    const s = await api<WorkspaceState>("/api/state");
    const changed: Record<string, number> = {};
    for (const o of s.orders) {
      const before = prev.current.get(o.id);
      if (before && before !== o.status) changed[o.id] = Date.now();
      prev.current.set(o.id, o.status);
    }
    if (Object.keys(changed).length) setFlash((f) => ({ ...f, ...changed }));
    setState(s);
    return s;
  }, []);

  const soon = useCallback(() => {
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => void refresh(), 120);
  }, [refresh]);

  useEffect(() => {
    let es: EventSource | null = null;
    let closed = false;
    refresh().then((s) => {
      if (closed) return;
      es = new EventSource(`/api/events?after=${s.cursor}`);
      es.onopen = () => setLive(true);
      es.onerror = () => setLive(false);
      for (const t of ["message.created", "order.created", "order.updated", "webhook.received", "reconcile.run"]) es.addEventListener(t, soon);
    });
    return () => {
      closed = true;
      es?.close();
    };
  }, [refresh, soon]);

  const awaiting = state?.orders.some((o) => o.status === "awaiting_payment" || o.status === "refund_pending") ?? false;
  useEffect(() => {
    if (!awaiting) return;
    const id = window.setInterval(() => void api("/api/reconcile", {}).catch(() => {}), 5000);
    return () => window.clearInterval(id);
  }, [awaiting]);

  return { state, refresh, flash, live };
}
