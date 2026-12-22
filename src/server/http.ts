import { cookies, headers } from "next/headers";
import { NextResponse } from "next/server";
import { HttpError } from "./orders/service";
import { MockHttpError } from "./mock/ziina-mock";
import { ensureWorkspace } from "./workspace";
import { sourceIp } from "./webhooks/verify";

export const WORKSPACE_COOKIE = "pt_ws";

/** Each visitor gets a private sandbox merchant, keyed by a cookie set in proxy.ts. */
export async function currentWorkspace(): Promise<string> {
  const id = (await cookies()).get(WORKSPACE_COOKIE)?.value;
  if (!id || !/^[0-9a-f-]{36}$/i.test(id)) throw new HttpError(401, "No workspace cookie; reload the page");
  await ensureWorkspace(id);
  return id;
}

export async function clientIp(): Promise<string> {
  return sourceIp(await headers()) ?? "unknown";
}

export function json(data: unknown, status = 200) {
  return NextResponse.json(data, { status, headers: { "cache-control": "no-store" } });
}

export async function handle(fn: () => Promise<unknown>) {
  try {
    return json(await fn());
  } catch (err) {
    if (err instanceof HttpError || err instanceof MockHttpError) return json({ message: err.message, code: String(err.status) }, err.status);
    if ((err as { code?: string }).code === "22P02") return json({ message: "Not found", code: "404" }, 404); // Postgres: an id in the path is not a uuid.
    console.error(err);
    return json({ message: "Internal error", code: "500" }, 500);
  }
}
