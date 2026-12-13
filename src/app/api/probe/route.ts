import { z } from "zod";
import { db } from "@/server/db";
import { config } from "@/server/config";
import { currentWorkspace, handle } from "@/server/http";
import { HttpError } from "@/server/orders/service";
import { sign } from "@/server/webhooks/verify";
import { MOCK_SOURCE_IP_HEADER } from "@/server/webhooks/receiver";
import { ZIINA_WEBHOOK_IPS } from "@/server/ziina/types";

const Body = z.object({ kind: z.enum(["forged_signature", "wrong_ip", "replay", "stale"]) });

/**
 * "Try to break it": sends a real HTTP request to this deployment's webhook endpoint and reports what it answered.
 * replay and stale are signed with the real secret: they stand in for Ziina re-delivering or delivering late.
 */
export const POST = (req: Request) =>
  handle(async () => {
    const parsed = Body.safeParse(await req.json().catch(() => null));
    if (!parsed.success) throw new HttpError(400, "kind must be forged_signature | wrong_ip | replay | stale");
    const kind = parsed.data.kind;
    const ws = await currentWorkspace();
    const pool = await db();
    const cfg = config();

    const paid = await pool.query(
      "select payment_intent_id, amount_fils from orders where workspace_id = $1 and payment_intent_id is not null and payment_status = 'completed' order by paid_at desc limit 1",
      [ws],
    );
    const target = paid.rows[0];
    if (!target) throw new HttpError(409, "Pay one order first, then try to break it");

    let raw: string;
    if (kind === "replay") {
      const last = await pool.query("select body from webhook_events where workspace_id = $1 and outcome = 'applied' and body is not null order by id desc limit 1", [ws]);
      if (!last.rows[0]) throw new HttpError(409, "No accepted webhook to replay yet");
      raw = JSON.stringify(last.rows[0].body);
    } else {
      const intent = await (await fetch(`${cfg.ziinaBaseUrl}/payment_intent/${target.payment_intent_id}`, { headers: { authorization: `Bearer ${cfg.ziinaToken}` } })).json();
      raw = JSON.stringify({ event: "payment_intent.status.updated", data: { ...intent, status: kind === "stale" ? "pending" : "completed" } });
    }
    const secret = kind === "forged_signature" ? "a-guessed-secret" : cfg.webhookSecret;
    const ip = kind === "wrong_ip" ? "185.220.101.4" : ZIINA_WEBHOOK_IPS[1];
    const res = await fetch(`${cfg.publicUrl}/api/webhooks/ziina`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-hmac-signature": sign(raw, secret), [MOCK_SOURCE_IP_HEADER]: ip },
      body: raw,
    });
    return { kind, httpStatus: res.status, response: await res.json().catch(() => null) };
  });
