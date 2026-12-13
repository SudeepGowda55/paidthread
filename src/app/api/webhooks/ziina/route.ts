import { NextResponse } from "next/server";
import { receiveWebhook } from "@/server/webhooks/receiver";

/** Ziina's webhook target. Reads the raw body (the HMAC is over the exact bytes) and answers fast. */
export async function POST(req: Request) {
  const raw = await req.text();
  const { httpStatus, outcome } = await receiveWebhook(raw, req.headers);
  return NextResponse.json({ received: httpStatus === 200, outcome }, { status: httpStatus });
}
