// Shapes from Ziina's published OpenAPI spec (payment-service-openapi.json).
// Amounts are in base units (fils): 10.50 AED is 1050.

export const PAYMENT_INTENT_STATUSES = [
  "requires_payment_instrument",
  "requires_user_action",
  "pending",
  "completed",
  "failed",
  "canceled",
] as const;
export type PaymentIntentStatus = (typeof PAYMENT_INTENT_STATUSES)[number];

export type RefundStatus = "pending" | "completed" | "failed";

export interface CreatePaymentIntentDto {
  amount: number;
  currency_code: string;
  message?: string;
  success_url?: string;
  cancel_url?: string;
  failure_url?: string;
  test?: boolean;
  /** Unix timestamp in milliseconds, as a string. */
  expiry?: string;
  allow_tips?: boolean;
}

export interface PaymentIntentCardDto {
  card_last_four?: string;
  card_brand?: "visa" | "mastercard" | "amex";
  card_funding_type?: "credit" | "debit" | "prepaid";
  card_category?: "consumer" | "commercial";
  card_bin?: string;
  card_issuer?: string;
  card_country_code?: string;
}

export interface ErrorDto {
  message: string;
  code: string;
}

export interface PaymentIntentDto {
  id: string;
  account_id: string;
  amount: number;
  tip_amount: number;
  vat_amount: number;
  settled: { amount: number; tip_amount: number; vat_amount: number; currency_code: string };
  fee_amount?: number;
  currency_code: string;
  created_at: string;
  status: PaymentIntentStatus;
  operation_id: string;
  message?: string;
  redirect_url?: string;
  embedded_url?: string;
  success_url?: string;
  cancel_url?: string;
  latest_error?: ErrorDto | null;
  allow_tips?: boolean;
  card_details?: PaymentIntentCardDto;
}

export interface InitiateRefundDto {
  /** Client-generated UUID; also our idempotency key. */
  id: string;
  payment_intent_id: string;
  amount?: number;
  currency_code?: string;
  test?: boolean;
}

export interface RefundDto {
  id: string;
  payment_intent_id: string;
  amount: number;
  currency_code: string;
  status: RefundStatus;
  created_at: string;
  error?: ErrorDto | null;
}

export type WebhookEvent =
  | { event: "payment_intent.status.updated"; data: PaymentIntentDto }
  | { event: "refund.status.updated"; data: RefundDto };

/** Webhooks only come from these addresses (docs.ziina.com/api-reference/webhook). */
export const ZIINA_WEBHOOK_IPS = ["3.29.184.186", "3.29.190.95", "20.233.47.127", "13.202.161.181"] as const;
