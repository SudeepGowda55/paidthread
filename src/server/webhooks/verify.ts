import { createHmac, createHash, timingSafeEqual } from "node:crypto";

/** Hex HMAC-SHA256 of the raw request body, as Ziina sends in X-Hmac-Signature. */
export function sign(rawBody: string, secret: string): string {
  return createHmac("sha256", secret).update(rawBody, "utf8").digest("hex");
}

/** Constant-time compare. Must run on the raw body bytes, before any JSON parsing. */
export function verifySignature(rawBody: string, header: string | null, secret: string): boolean {
  if (!header || !/^[0-9a-f]{64}$/i.test(header.trim())) return false;
  const expected = Buffer.from(sign(rawBody, secret), "hex");
  const given = Buffer.from(header.trim().toLowerCase(), "hex");
  return expected.length === given.length && timingSafeEqual(expected, given);
}

export function isAllowedIp(ip: string | null, allowed: readonly string[]): boolean {
  if (!ip) return false;
  const normalized = ip.replace(/^::ffff:/, "").trim();
  return allowed.includes(normalized);
}

/** The left-most address in X-Forwarded-For is the client as seen by the edge proxy. */
export function sourceIp(headers: Headers): string | null {
  return headers.get("x-forwarded-for")?.split(",")[0]?.trim() || headers.get("x-real-ip") || null;
}

export const sha256 = (s: string) => createHash("sha256").update(s, "utf8").digest("hex");
