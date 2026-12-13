import type { CreatePaymentIntentDto, InitiateRefundDto, PaymentIntentDto, RefundDto } from "./types";
import { config } from "../config";

export class ZiinaError extends Error {
  constructor(
    message: string,
    readonly status: number | null,
    readonly retryable: boolean,
  ) {
    super(message);
  }
}

/** Thin typed client for the Ziina API. The base URL decides whether it talks to Ziina or the bundled mock. */
export class ZiinaClient {
  constructor(
    private readonly baseUrl: string,
    private readonly token: string,
    private readonly timeoutMs = 8000,
  ) {}

  createPaymentIntent(body: CreatePaymentIntentDto) {
    return this.request<PaymentIntentDto>("POST", "/payment_intent", body);
  }

  getPaymentIntent(id: string) {
    return this.request<PaymentIntentDto>("GET", `/payment_intent/${encodeURIComponent(id)}`);
  }

  createRefund(body: InitiateRefundDto) {
    return this.request<RefundDto>("POST", "/refund", body);
  }

  getRefund(id: string) {
    return this.request<RefundDto>("GET", `/refund/${encodeURIComponent(id)}`);
  }

  setWebhook(url: string, secret?: string) {
    return this.request<{ success: boolean; error?: string }>("POST", "/webhook", { url, secret });
  }

  private async request<T>(method: string, path: string, body?: unknown): Promise<T> {
    let res: Response;
    try {
      res = await fetch(`${this.baseUrl}${path}`, {
        method,
        headers: { authorization: `Bearer ${this.token}`, "content-type": "application/json" },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: AbortSignal.timeout(this.timeoutMs),
        cache: "no-store",
      });
    } catch (err) {
      // Timeout or network error: the request may or may not have reached Ziina.
      throw new ZiinaError(`Ziina ${method} ${path} did not answer: ${(err as Error).message}`, null, true);
    }
    const text = await res.text();
    if (!res.ok) {
      const message = safeJson<{ message?: string }>(text)?.message ?? text.slice(0, 200);
      throw new ZiinaError(`Ziina ${method} ${path} -> ${res.status}: ${message}`, res.status, res.status >= 500);
    }
    return JSON.parse(text) as T;
  }
}

function safeJson<T>(text: string): T | undefined {
  try {
    return JSON.parse(text) as T;
  } catch {
    return undefined;
  }
}

export function ziina(): ZiinaClient {
  const c = config();
  return new ZiinaClient(c.ziinaBaseUrl, c.ziinaToken);
}
