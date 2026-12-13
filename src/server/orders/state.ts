import type { PaymentIntentStatus, RefundStatus } from "../ziina/types";

/**
 * Ziina gives no event id or sequence number, and retries a failed delivery three times,
 * so the same status can arrive twice and an older status can arrive after a newer one.
 * Statuses only move forward; terminal ones never change.
 */
const RANK: Record<PaymentIntentStatus, number> = {
  requires_payment_instrument: 0,
  requires_user_action: 1,
  pending: 2,
  completed: 3,
  failed: 3,
  canceled: 3,
};

export const isTerminal = (s: PaymentIntentStatus) => RANK[s] === 3;

export type Transition = "apply" | "duplicate" | "stale";

export function paymentTransition(current: PaymentIntentStatus | null, next: PaymentIntentStatus): Transition {
  if (current === null) return "apply";
  if (current === next) return "duplicate";
  if (isTerminal(current)) return "stale";
  return RANK[next] > RANK[current] ? "apply" : "stale";
}

export type OrderStatus =
  | "draft"
  | "awaiting_payment"
  | "paid"
  | "failed"
  | "expired"
  | "refund_pending"
  | "refunded"
  | "refund_failed";

/** What the order should show for a payment-intent status, given where the order is now. */
export function orderStatusFor(current: OrderStatus, intent: PaymentIntentStatus): OrderStatus {
  if (current !== "awaiting_payment") return current;
  if (intent === "completed") return "paid";
  if (intent === "failed") return "failed";
  if (intent === "canceled") return "expired";
  return "awaiting_payment";
}

export function refundTransition(current: string, next: RefundStatus): Transition {
  if (current === next) return "duplicate";
  if (current === "completed" || current === "failed") return "stale";
  return "apply";
}
