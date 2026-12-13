import { tx, type Db } from "../db";
import { config } from "../config";
import { emit } from "../events";
import { applyIntent, applyRefund } from "../orders/service";
import { PAYMENT_INTENT_STATUSES, type WebhookEvent } from "../ziina/types";
import { isAllowedIp, sha256, sourceIp, verifySignature } from "./verify";

export type WebhookOutcome =
  | "applied"
  | "duplicate"
  | "stale"
  | "unknown_object"
  | "bad_signature"
  | "ip_blocked"
  | "malformed";

export interface WebhookResult {
  httpStatus: number;
  outcome: WebhookOutcome;
}

/** In mock mode the request really comes from our own server, so the mock states the address it stands in for. */
export const MOCK_SOURCE_IP_HEADER = "x-ziina-mock-source-ip";

function parse(raw: string): WebhookEvent | null {
  try {
    const body = JSON.parse(raw);
    if (body?.event === "payment_intent.status.updated" && typeof body.data?.id === "string" && PAYMENT_INTENT_STATUSES.includes(body.data.status)) return body;
    if (body?.event === "refund.status.updated" && typeof body.data?.id === "string" && ["pending", "completed", "failed"].includes(body.data.status)) return body;
    return null;
  } catch {
    return null;
  }
}

async function workspaceFor(c: Db, event: WebhookEvent | null): Promise<string | null> {
  if (!event) return null;
  const r =
    event.event === "payment_intent.status.updated"
      ? await c.query("select workspace_id from orders where payment_intent_id = $1", [event.data.id])
      : await c.query("select o.workspace_id from refunds r join orders o on o.id = r.order_id where r.id = $1", [event.data.id]);
  return r.rows[0]?.workspace_id ?? null;
}

/**
 * Checks run on the raw body before anything is trusted: source address, then HMAC.
 * Every request is logged, accepted or not. Accepted events are applied in the same transaction as the log row,
 * and the answer is 200 even for duplicates and stale events so Ziina stops retrying.
 */
export async function receiveWebhook(raw: string, headers: Headers): Promise<WebhookResult> {
  const cfg = config();
  const ip = cfg.mode === "mock" ? headers.get(MOCK_SOURCE_IP_HEADER) ?? sourceIp(headers) : sourceIp(headers);
  const ipOk = isAllowedIp(ip, cfg.allowedIps);
  const sigOk = verifySignature(raw, headers.get("x-hmac-signature"), cfg.webhookSecret);
  const event = parse(raw);
  const hash = sha256(raw);

  return tx(async (c) => {
    let outcome: WebhookOutcome;
    let httpStatus = 200;
    if (!ipOk) [outcome, httpStatus] = ["ip_blocked", 403];
    else if (!sigOk) [outcome, httpStatus] = ["bad_signature", 401];
    else if (!event) [outcome, httpStatus] = ["malformed", 400];
    else {
      const applied = event.event === "payment_intent.status.updated" ? await applyIntent(c, event.data, "webhook") : await applyRefund(c, event.data);
      outcome = applied.transition === "unknown_intent" ? "unknown_object" : applied.transition === "apply" ? "applied" : applied.transition;
    }
    const workspaceId = await workspaceFor(c, event);
    const logged = await c.query(
      `insert into webhook_events (event, object_id, status, source_ip, ip_ok, sig_ok, body_sha256, outcome, workspace_id, body)
       values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) returning id, received_at, event, object_id, status, source_ip, ip_ok, sig_ok, outcome`,
      [event?.event ?? null, event?.data.id ?? null, event?.data.status ?? null, ip, ipOk, sigOk, hash, outcome, workspaceId, event ? raw : null],
    );
    if (workspaceId) await emit(c, workspaceId, "webhook.received", logged.rows[0]);
    return { httpStatus, outcome };
  });
}
