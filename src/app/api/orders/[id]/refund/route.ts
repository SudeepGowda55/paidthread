import { currentWorkspace, handle } from "@/server/http";
import { refundOrder } from "@/server/orders/service";

export const POST = (_req: Request, ctx: { params: Promise<{ id: string }> }) =>
  handle(async () => ({ order: await refundOrder(await currentWorkspace(), (await ctx.params).id) }));
