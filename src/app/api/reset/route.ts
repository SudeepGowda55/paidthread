import { currentWorkspace, handle } from "@/server/http";
import { tx } from "@/server/db";

/** Clear this visitor's sandbox (orders, chat, its webhook log). The catalogue stays. */
export const POST = () =>
  handle(async () => {
    const ws = await currentWorkspace();
    await tx(async (c) => {
      await c.query("delete from orders where workspace_id = $1", [ws]);
      await c.query("delete from messages where workspace_id = $1 and (author <> 'system' or order_id is not null)", [ws]);
      await c.query("delete from webhook_events where workspace_id = $1", [ws]);
      await c.query("insert into events (workspace_id, type, payload) values ($1, 'order.updated', '{\"reset\":true}')", [ws]);
    });
    return { ok: true };
  });
