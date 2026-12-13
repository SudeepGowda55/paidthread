import { NextResponse, type NextRequest } from "next/server";

const COOKIE = "pt_ws";

/** Give every visitor a sandbox workspace id before any page or API route runs. */
export function proxy(request: NextRequest) {
  if (request.cookies.get(COOKIE)) return NextResponse.next();
  const id = crypto.randomUUID();
  const headers = new Headers(request.headers);
  headers.set("cookie", [request.headers.get("cookie"), `${COOKIE}=${id}`].filter(Boolean).join("; "));
  const res = NextResponse.next({ request: { headers } });
  res.cookies.set(COOKIE, id, { httpOnly: true, sameSite: "lax", secure: request.nextUrl.protocol === "https:", maxAge: 60 * 60 * 24 * 30, path: "/" });
  return res;
}

export const config = {
  matcher: ["/console/:path*", "/ledger/:path*", "/settings/:path*", "/api/state", "/api/chat", "/api/orders", "/api/orders/:path*", "/api/ledger", "/api/events", "/api/probe", "/api/reset"],
};
