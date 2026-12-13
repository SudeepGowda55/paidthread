import { z } from "zod";
import { currentWorkspace, handle } from "@/server/http";
import { createDraft, HttpError, listOrders } from "@/server/orders/service";
import { db } from "@/server/db";

const Body = z.object({
  customer_name: z.string().min(1).max(80),
  items: z.array(z.object({ product_id: z.string(), qty: z.number().int().min(1).max(50) })).min(1).max(20),
  delivery: z.boolean().default(false),
  notes: z.string().max(200).nullish(),
});

export const GET = () => handle(async () => ({ orders: await listOrders(await db(), await currentWorkspace(), 1000) }));

/** Create a draft order without the chat, e.g. from a DM bot that already knows the items. */
export const POST = (req: Request) =>
  handle(async () => {
    const parsed = Body.safeParse(await req.json().catch(() => null));
    if (!parsed.success) throw new HttpError(400, parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; "));
    return { order: await createDraft(await currentWorkspace(), parsed.data) };
  });
