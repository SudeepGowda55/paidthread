import type { Db } from "./db";

export type EventType =
  | "message.created"
  | "order.created"
  | "order.updated"
  | "webhook.received"
  | "reconcile.run";

/** Outbox write. Call inside the same transaction as the change it describes. */
export async function emit(c: Db, workspaceId: string, type: EventType, payload: unknown): Promise<void> {
  await c.query("insert into events (workspace_id, type, payload) values ($1, $2, $3)", [workspaceId, type, JSON.stringify(payload)]);
}
