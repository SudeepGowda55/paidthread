import { after } from "next/server";
import { handle } from "@/server/http";
import * as mock from "@/server/mock/ziina-mock";

/** Ziina API stand-in: same paths, bodies and responses as api-v2.ziina.com/api, plus the hosted page's actions under _hosted. */
type Ctx = { params: Promise<{ path: string[] }> };

const defer: mock.Defer = (task) => after(task);

function account(req: Request): string {
  const token = req.headers.get("authorization")?.replace(/^Bearer\s+/i, "");
  if (!token) throw new mock.MockHttpError(401, "Missing bearer token");
  return mock.accountIdFor(token);
}

async function body<T>(req: Request): Promise<T> {
  return (await req.json().catch(() => ({}))) as T;
}

export const GET = (req: Request, ctx: Ctx) =>
  handle(async () => {
    const [resource, id] = (await ctx.params).path;
    if (resource === "payment_intent" && id) return mock.getIntent(account(req), id);
    if (resource === "refund" && id) return mock.getRefund(account(req), id);
    if (resource === "_hosted" && id) return mock.getIntent(undefined, id);
    if (resource === "status") return { status: "ok", mock: true };
    throw new mock.MockHttpError(404, "Not found");
  });

export const POST = (req: Request, ctx: Ctx) =>
  handle(async () => {
    const [resource, id, action] = (await ctx.params).path;
    if (resource === "payment_intent" && !id) return mock.createIntent(account(req), await body(req));
    if (resource === "refund" && !id) return mock.createRefund(account(req), await body(req), defer);
    if (resource === "webhook") return mock.setWebhook(account(req), await body(req));
    if (resource === "_hosted" && id && action === "pay") {
      const { outcome } = await body<{ outcome?: "success" | "decline" }>(req);
      return mock.pay(id, outcome === "decline" ? "decline" : "success", defer);
    }
    if (resource === "_hosted" && id && action === "network") {
      const { drop } = await body<{ drop?: boolean }>(req);
      await mock.setDropWebhooks(id, Boolean(drop));
      return { drop: Boolean(drop) };
    }
    throw new mock.MockHttpError(404, "Not found");
  });

export const DELETE = (req: Request, ctx: Ctx) =>
  handle(async () => {
    const [resource] = (await ctx.params).path;
    if (resource === "webhook") return mock.deleteWebhook(account(req));
    throw new mock.MockHttpError(404, "Not found");
  });
