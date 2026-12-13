import { z } from "zod";
import { clientIp, currentWorkspace, handle } from "@/server/http";
import { handleCustomerMessage } from "@/server/orders/chat";
import { addMessage, HttpError } from "@/server/orders/service";
import { tx } from "@/server/db";

const Body = z.object({
  text: z.string().min(1).max(600),
  author: z.enum(["customer", "merchant"]).default("customer"),
  contact: z.string().min(1).max(40).default("Ahmed"),
});

export const POST = (req: Request) =>
  handle(async () => {
    const parsed = Body.safeParse(await req.json().catch(() => null));
    if (!parsed.success) throw new HttpError(400, "Expected { text, author?, contact? }");
    const ws = await currentWorkspace();
    if (parsed.data.author === "merchant") return { message: await tx((c) => addMessage(c, ws, "merchant", parsed.data.text)) };
    return handleCustomerMessage(ws, parsed.data.text, parsed.data.contact, await clientIp());
  });
