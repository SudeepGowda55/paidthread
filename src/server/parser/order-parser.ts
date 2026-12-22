import { z } from "zod";
import type { Product } from "../lib/money";
import { chatJson, llmInfo } from "./llm";

export interface ParsedOrder {
  kind: "order" | "not_order";
  customer_name: string | null;
  items: { product_id: string; qty: number }[];
  unavailable: string[];
  unknown: string[];
  delivery: boolean;
  notes: string | null;
  parser: string;
}

const ModelOutput = z.object({
  kind: z.enum(["order", "not_order"]),
  customer_name: z.string().nullable().optional(),
  items: z.array(z.object({ product_id: z.string(), qty: z.number().int().min(1).max(50) })).default([]),
  unknown_items: z.array(z.string()).default([]),
  delivery: z.boolean().default(false),
  notes: z.string().nullable().optional(),
});

function systemPrompt(catalogue: Product[]): string {
  const menu = catalogue.map((p) => `- ${p.id}: ${p.name}${p.active ? "" : " (SOLD OUT)"}; also called: ${p.aliases.join(", ")}`).join("\n");
  return `You read a customer's chat messages to a small bakery and extract the order.
Reply with JSON only:
{"kind":"order"|"not_order","customer_name":string|null,"items":[{"product_id":string,"qty":integer}],"unknown_items":[string],"delivery":boolean,"notes":string|null}

Rules:
- product_id must be one of the ids below. Never invent ids. Never output prices.
- A thing the customer wants that is not on the menu goes in unknown_items, in their words.
- qty: "a"/"an"/"one" = 1, "a couple" = 2, "half a dozen" = 6, "a dozen" = 12 of that product unit (boxes, trays, loaves, bottles).
- Later messages change earlier ones ("make it 3", "actually no karak").
- customer_name: the person the order is for if a name is given, else null.
- delivery: true if they ask for delivery or give an address or area; false for pickup or if not said.
- notes: delivery area, time, or message for a card. Short.
- kind is "not_order" if there is no request to buy anything.

Menu:
${menu}`;
}

export async function parseOrder(messages: string[], catalogue: Product[], useModel: boolean): Promise<ParsedOrder> {
  if (useModel && llmInfo()) {
    try {
      const { data, model } = await chatJson(systemPrompt(catalogue), messages.map((m, i) => `Message ${i + 1}: ${m}`).join("\n"));
      return finish(ModelOutput.parse(data), catalogue, `${llmInfo()!.provider}:${model}`);
    } catch (err) {
      // Fall through to the rule-based parser so the chat keeps working.
      console.warn(`order parser: model failed, using rules (${(err as Error).message.slice(0, 160)})`);
    }
  }
  return ruleParse(messages, catalogue);
}

/** Server-side guard on model output: ids must exist, sold-out items are pulled out, duplicates merged. */
function finish(out: z.infer<typeof ModelOutput>, catalogue: Product[], parser: string): ParsedOrder {
  const byId = new Map(catalogue.map((p) => [p.id, p]));
  const items = new Map<string, number>();
  const unavailable: string[] = [];
  const unknown = [...out.unknown_items];
  for (const it of out.items) {
    const p = byId.get(it.product_id);
    if (!p) unknown.push(it.product_id);
    else if (!p.active) unavailable.push(p.name);
    else items.set(p.id, (items.get(p.id) ?? 0) + it.qty);
  }
  return {
    kind: items.size || unavailable.length || (out.kind === "order" && unknown.length) ? "order" : "not_order",
    customer_name: out.customer_name?.trim() || null,
    items: [...items].map(([product_id, qty]) => ({ product_id, qty })),
    unavailable,
    unknown,
    delivery: out.delivery,
    notes: out.notes?.trim() || null,
    parser,
  };
}

export const CORRECTION = /\b(make it|change (it )?to|actually)\b/i;

const NUMBER_WORDS: Record<string, number> = {
  a: 1, an: 1, one: 1, single: 1, two: 2, couple: 2, pair: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, dozen: 12,
};

/** Keyword fallback for when no model is available or the model fails. Handles the common phrasings only. */
export function ruleParse(messages: string[], catalogue: Product[]): ParsedOrder {
  const items = new Map<string, number>();
  const unavailable = new Set<string>();
  let delivery = false;
  let name: string | null = null;
  let notes: string | null = null;
  const names = catalogue
    .flatMap((p) => [p.name.toLowerCase().replace(/\s*\(.*\)/, ""), ...p.aliases].map((alias) => ({ alias: alias.toLowerCase(), p })))
    .sort((a, b) => b.alias.length - a.alias.length);

  for (const message of messages) {
    let text = ` ${message.toLowerCase().replace(/[^a-z0-9'\s]/g, " ").replace(/\s+/g, " ")} `;
    const setTo = CORRECTION.test(text);
    for (const { alias, p } of names) {
      const at = text.indexOf(` ${alias} `);
      if (at < 0) continue;
      const before = text.slice(0, at).trim().split(" ").slice(-4);
      let qty = 1;
      for (const w of before.reverse()) {
        if (/^\d+$/.test(w)) { qty = Number(w); break; }
        if (w in NUMBER_WORDS) { qty = w === "dozen" && before.includes("half") ? 6 : NUMBER_WORDS[w]; break; }
      }
      text = text.slice(0, at) + " ".repeat(alias.length + 1) + text.slice(at + alias.length + 1);
      if (!p.active) unavailable.add(p.name);
      else items.set(p.id, setTo ? qty : (items.get(p.id) ?? 0) + qty);
    }
    if (/\b(deliver|delivery|send (it )?to|drop (it )?at|address)\b/.test(text)) delivery = true;
    if (/\b(pick ?up|collect)\b/.test(text)) delivery = false;
    const who = message.match(/\bfor ([A-Z][a-z]+)\b/);
    if (who) name = who[1];
    const area = message.match(/\b(?:deliver(?:ed)?|send it|drop it)\s+(?:to|at|in)\s+([A-Za-z' ]{3,30})/i);
    if (area) notes = `Deliver to ${area[1].trim()}`;
  }
  return {
    kind: items.size || unavailable.size ? "order" : "not_order",
    customer_name: name,
    items: [...items].map(([product_id, qty]) => ({ product_id, qty })),
    unavailable: [...unavailable],
    unknown: [],
    delivery,
    notes,
    parser: "rules",
  };
}
