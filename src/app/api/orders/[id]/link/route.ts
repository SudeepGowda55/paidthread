import { currentWorkspace, handle } from "@/server/http";
import { createPaymentLink } from "@/server/orders/service";

export const POST = (_req: Request, ctx: { params: Promise<{ id: string }> }) =>
  handle(async () => createPaymentLink(await currentWorkspace(), (await ctx.params).id));
