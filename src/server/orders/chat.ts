import { db, tx } from "../db";
import { allow } from "../lib/rate-limit";
import { formatAed, MAX_QTY } from "../lib/money";
import { CORRECTION, parseOrder, type ParsedOrder } from "../parser/order-parser";
import { catalogue } from "../workspace";
import { addMessage, createDraft, HttpError, updateDraft } from "./service";

/** Why the merchant must confirm a quantity before anything is drafted, or null. */
function doubtIn(parsed: ParsedOrder): string | null {
  if (parsed.unclear.length) return `Quantity not clear for ${parsed.unclear.join(", ")}`;
  return parsed.items.some((i) => i.qty > MAX_QTY) ? `More than ${MAX_QTY} of one item` : null;
}

interface LastRead {
  id: string;
  order_id: string | null;
  open: boolean;
  asked: boolean;
  parser: string | null;
  messages: string[] | null;
}

/**
 * A customer message arrives in the (simulated) chat. Read every customer message since the last drafted order,
 * extract the order, and put a priced draft in front of the merchant. A correction ("actually make it 4") is read
 * together with the messages behind the last draft and updates that draft, as long as no link was requested.
 * Nothing is charged until the merchant sends the link.
 */
export async function handleCustomerMessage(workspaceId: string, text: string, contact: string, ip: string) {
  const body = text.trim().slice(0, 600);
  if (!body) throw new HttpError(400, "Message is empty");
  await tx((c) => addMessage(c, workspaceId, "customer", body, undefined, { contact }));

  const pool = await db();
  const last = (
    await pool.query(
      `select m.id, m.order_id, m.meta->>'parser' as parser, m.meta->'messages' as messages,
              coalesce(o.status = 'draft' and o.link_state = 'none', true) as open, m.meta->>'kind' = 'limit' as asked
         from messages m left join orders o on o.id = m.order_id
        where m.workspace_id = $1 and m.author = 'assistant' and m.meta->>'kind' in ('draft', 'limit')
        order by m.id desc limit 1`,
      [workspaceId],
    )
  ).rows[0] as LastRead | undefined;
  const thread = await pool.query(
    `select body from messages where workspace_id = $1 and author = 'customer'
       and id > $2 order by id desc limit 6`,
    [workspaceId, last?.id ?? 0],
  );
  const messages: string[] = thread.rows.map((r) => r.body).reverse();
  const menu = await catalogue(pool, workspaceId);
  // Per address, then for everyone together: all visitors share one model key.
  const read = async (texts: string[]) => parseOrder(texts, menu, (await allow(`parse:${ip}`, 30, 600)) && (await allow("parse:all", 100, 86_400)));
  let parsed = await read(messages);
  let source = messages;
  let revising: string | null = null;
  const correcting = parsed.items.length === 0 || CORRECTION.test(body);
  // The rule parser must not re-read (and possibly worsen) a draft the model made.
  const canRevise = (p: ParsedOrder) => p.parser !== "rules" || last?.parser === "rules" || !last?.order_id;
  if (last?.open && last.messages && last.messages.length < 12 && (correcting || last.asked)) {
    const together = await read([...last.messages, ...messages]);
    // After a question, a message that leaves it unanswered but is clear by itself is a new order.
    if ((together.items.length || together.unclear.length) && canRevise(together) && (correcting || doubtIn(parsed) || !doubtIn(together))) {
      parsed = together;
      source = [...last.messages, ...messages];
      revising = last.order_id;
    }
  }

  const problems = [
    ...parsed.unavailable.map((n) => `${n} is sold out`),
    ...parsed.unknown.map((n) => `"${n}" is not on the menu`),
  ];

  const doubt = doubtIn(parsed);
  if (doubt) {
    // The question keeps the messages behind it, so the answer is read together with them. When the rules could not read
    // a model-made draft it is only a hint: that draft stays the last one, for when the model is back.
    const kind = last?.open && !canRevise(parsed) ? "hint" : "limit";
    await tx((c) => addMessage(c, workspaceId, "assistant", `${doubt}: confirm the quantity with the customer first.`, revising ?? undefined, { kind, parser: parsed.parser, messages: source }));
    return { parsed, order: null };
  }

  if (parsed.kind === "not_order" || parsed.items.length === 0) {
    const hint = problems.length
      ? `${problems.join("; ")}. Suggested reply: "Sorry, that one isn't available right now. Can I offer you something else from the menu?"`
      : "No order in this message yet.";
    await tx((c) => addMessage(c, workspaceId, "assistant", hint, undefined, { kind: "hint", parser: parsed.parser }));
    return { parsed, order: null };
  }

  const input = { customer_name: parsed.customer_name ?? contact, items: parsed.items, notes: parsed.notes, delivery: parsed.delivery };
  const order = revising ? await updateDraft(workspaceId, revising, input) : await createDraft(workspaceId, input);
  if (!order) {
    await tx((c) => addMessage(c, workspaceId, "assistant", problems.length ? `${problems.join("; ")}. The draft is unchanged.` : "Nothing in this message changes the draft.", undefined, { kind: "hint", parser: parsed.parser }));
    return { parsed, order: null };
  }
  const summary = `Draft ${order.ref} for ${order.customer_name}: ${order.items.map((i) => `${i.qty} × ${i.name}`).join(", ")}${order.delivery_fils ? `, delivery ${formatAed(order.delivery_fils)}` : ""}. Total ${formatAed(order.amount_fils)}.${problems.length ? ` Note: ${problems.join("; ")}.` : ""}`;
  await tx((c) => addMessage(c, workspaceId, "assistant", summary, order.id, { kind: "draft", parser: parsed.parser, problems, messages: source }));
  return { parsed, order };
}
