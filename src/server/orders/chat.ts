import { db, tx } from "../db";
import { allow } from "../lib/rate-limit";
import { formatAed } from "../lib/money";
import { parseOrder } from "../parser/order-parser";
import { catalogue } from "../workspace";
import { addMessage, createDraft, HttpError } from "./service";

/**
 * A customer message arrives in the (simulated) chat. Read every customer message since the last drafted order,
 * extract the order, and put a priced draft in front of the merchant. Nothing is charged until the merchant sends the link.
 */
export async function handleCustomerMessage(workspaceId: string, text: string, contact: string, ip: string) {
  const body = text.trim().slice(0, 600);
  if (!body) throw new HttpError(400, "Message is empty");
  await tx((c) => addMessage(c, workspaceId, "customer", body, undefined, { contact }));

  const pool = await db();
  const thread = await pool.query(
    `select body from messages where workspace_id = $1 and author = 'customer'
       and id > coalesce((select max(id) from messages where workspace_id = $1 and author = 'assistant' and meta->>'kind' = 'draft'), 0)
     order by id desc limit 6`,
    [workspaceId],
  );
  const menu = await catalogue(pool, workspaceId);
  const useModel = await allow(`parse:${ip}`, 30, 600);
  const parsed = await parseOrder(thread.rows.map((r) => r.body).reverse(), menu, useModel);

  const problems = [
    ...parsed.unavailable.map((n) => `${n} is sold out`),
    ...parsed.unknown.map((n) => `"${n}" is not on the menu`),
  ];

  if (parsed.kind === "not_order" || parsed.items.length === 0) {
    const hint = problems.length
      ? `${problems.join("; ")}. Suggested reply: "Sorry, that one isn't available right now. Can I offer you something else from the menu?"`
      : "No order in this message yet.";
    await tx((c) => addMessage(c, workspaceId, "assistant", hint, undefined, { kind: "hint", parser: parsed.parser }));
    return { parsed, order: null };
  }

  const order = await createDraft(workspaceId, {
    customer_name: parsed.customer_name ?? contact,
    items: parsed.items,
    notes: parsed.notes,
    delivery: parsed.delivery,
  });
  const summary = `Draft ${order.ref} for ${order.customer_name}: ${order.items.map((i) => `${i.qty} × ${i.name}`).join(", ")}${order.delivery_fils ? `, delivery ${formatAed(order.delivery_fils)}` : ""}. Total ${formatAed(order.amount_fils)}.${problems.length ? ` Note: ${problems.join("; ")}.` : ""}`;
  await tx((c) => addMessage(c, workspaceId, "assistant", summary, order.id, { kind: "draft", parser: parsed.parser, problems }));
  return { parsed, order };
}
