import { z } from "zod";
import { MAX_QTY, type Product } from "../lib/money";
import { chatJson, llmInfo } from "./llm";

export interface ParsedOrder {
  kind: "order" | "not_order";
  customer_name: string | null;
  items: { product_id: string; qty: number }[];
  unavailable: string[];
  unknown: string[];
  /** Products, or quoted words, whose quantity could not be read. The merchant is asked instead of guessing. */
  unclear: string[];
  delivery: boolean;
  notes: string | null;
  parser: string;
}

// No upper limit on qty: chat.ts asks the merchant to confirm large ones.
const ModelOutput = z.object({
  kind: z.enum(["order", "not_order"]),
  customer_name: z.string().nullable().optional(),
  items: z.array(z.object({ product_id: z.string(), qty: z.number().int().min(1) })).default([]),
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
    unclear: [],
    delivery: out.delivery,
    notes: out.notes?.trim() || null,
    parser,
  };
}

export const CORRECTION = /\b(make it|change (it )?to|actually)\b/i;

const NUMBER_WORDS: Record<string, number> = {
  a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
  eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19,
  twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90, half: 0.5,
  // Seen as a quantity, but not a number we can use.
  few: NaN, several: NaN, many: NaN, some: NaN, lot: NaN, lots: NaN, loads: NaN, dozens: NaN, hundreds: NaN, thousands: NaN, carton: NaN, cartons: NaN, crate: NaN, crates: NaN,
};
const MULTIPLIERS: Record<string, number> = { couple: 2, pair: 2, dozen: 12, hundred: 100, thousand: 1000 };

const isQty = (w = "") => /^\d/.test(w) || Object.hasOwn(NUMBER_WORDS, w) || Object.hasOwn(MULTIPLIERS, w);

/** "5 dozen" = 60, "half a dozen" = 6, "twenty five" = 25; NaN when the words do not add up to one number. */
function readQty(words: string[]): number {
  let v: number | undefined;
  for (const w of words) {
    if (Object.hasOwn(MULTIPLIERS, w)) v = (v ?? 1) * MULTIPLIERS[w];
    else if (v === 0.5 && w === "a") continue;
    else {
      const n = NUMBER_WORDS[w] ?? (/^\d+$/.test(w) ? Number(w) : NaN);
      if (v === undefined) v = n;
      else v = v >= 20 && v % 10 === 0 && n < 10 && !/\d/.test(w) ? v + n : NaN;
    }
  }
  return v ?? NaN;
}

const UNIT = "x|qty|quantity|pcs?|pieces?|box(?:es)?|trays?|bottles?|loaf|loaves|cakes?|cookies|please|pls";
/** Words that may stand between a product and the quantity after it: "karak bottles, x 60". */
const BETWEEN = new RegExp(`^(?:,|${UNIT})$`);
const PACK_AFTER = new RegExp(` @(\\S+)((?: (?:${UNIT}))*) pack(\\d+) `, "g");
/** All a message may hold besides the number to count as a new quantity for the only item: "sorry, make it 4 boxes", "yes 2". */
const CORRECTION_FILLER = new RegExp(`^(?:,|and|no|wait|sorry|actually|make|it|that|change|to|just|only|instead|yes|yeah|ok|okay|i|mean|meant|want|${UNIT})$`);
/** These count only in front of a product: "karak, many thanks" is not a quantity. */
const ONLY_BEFORE_ITEM = /^(?:(?:a|an|one|many|some|lots?)(?: |$))+$/;
/** "Luqaimat tray (20)", "a box of 12 date cookies": the number belongs to the menu name when it is that product's pack size. */
const packSize = (p?: Product) => p?.name.match(/\((\d+)\)/)?.[1];

// What the words before (or after) a number say about it, for numbers that belong to no product.
const TIME = /\b(?:at|by|until|till|before|after|around)$/;
const ADDRESS = "villa|house|flat|apt|apartment|unit|building|floor|street|road|warehouse|cluster|gate|phase|block|jumeirah|barsha|quoz";
/** "villa 12", but not "for the villa 12". */
const ADDRESS_NUMBER = new RegExp(`(?<!\\b(?:the|my|our|your) )\\b(?:${ADDRESS})$`);
const ROOM = /\b(?:office|shop|room|tower)$/;
const RANGE_END = /\b(?:between|from|at|around) \S+ (?:and|to|or|till|until)$/;
/** "deliver to Al Warqa 3": the number belongs to the address. */
const DELIVERY_PLACE = /\b(?:deliver\w*|send|drop)\b(?: (?!and |make |change )[a-z']+)* (?:to|in|at)(?: (?!and |make |change )[a-z']+)+$/;
const PEOPLE = /^(?:people|persons?|guests?|pax|kids|adults|friends|of us)\b/;
/** Words that lead into a quantity: "make it 60", "2 karak and 3 ...", or a number that starts its own clause. */
const LEAD = /(?:^|,|\b(?:and|or|x|it|that|them|make|be|do|want|need|get|have|take|send|actually|sorry|no|wait|just|only|say|said|mean|meant|rather|yes|maybe|then|packs|boxes|change to))$/;
const COUNTED = new RegExp(`^(?:more|extra|(?!please|pls)(?:${UNIT}))$`);

const MONTH = "(?:jan(?:uary)?|feb(?:ruary)?|march|apr(?:il)?|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?|may(?! (?:be|i|we|you)\\b))";
const NOT_QTY = new RegExp(
  [
    // Phone numbers, never longer than the number itself: in "050 123 4567 60 karak" the 60 is a quantity.
    String.raw`(?:\b0|(?:\+|\b00|\b)971[ -]?(?:\(0\)[ -]?)?)(?:5\d|[1-46-9])(?:[ -]?\d){7}\b`,
    String.raw`\+(?!971)\d{1,3}(?:[ ()-]{0,2}(?!\d{3} *[a-z])\d{3,}){2,4}\b`,
    String.raw`\b\d{1,2}/\d{1,2}/\d{2,4}\b`, // dates
    String.raw`\b(?:1[3-9]|2\d|3[01])/(?:1[0-2]|0?[1-9])\b`,
    String.raw`(?<=\b(?:on|by|before) )\d{1,2}/\d{1,2}\b`,
    String.raw`\b(?:3[01]|[12]?\d)(?:st|nd|rd|th)?(?: of)? ${MONTH}\b`,
    String.raw`\b${MONTH} (?:3[01]|[12]?\d)(?:st|nd|rd|th)?\b(?! *[a-z])`, // "in june 60 karak" and "july 5 karak" are orders
    String.raw`\b\d{1,2}:\d{2}\b`,
    String.raw`\b\d+(?:\.\d+)?\s*(?:am|pm|o'?clock|ml|aed|dhs?|dirhams?|mins?|minutes|hours?|hrs?|st|nd|rd|th)\b`,
    String.raw`\b(?:aed|dhs?)\s*\d+(?:\.\d+)?\b`,
  ].join("|"),
  "g",
);
/** Changes relative to something else ("2 each", "no karak"), which these rules cannot work out. */
const RELATIVE = /\b(each|double|twice|triple|instead)\b|\b(no|less|fewer|except|without|remove|cancel) (the |my )?@/;

/** Lower-case words, with "," for any break in the sentence. */
function normalise(message: string): string {
  const text = message
    .toLowerCase()
    .replace(/[\u0660-\u0669]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[×*]/g, " x ")
    .replace(/(\d),(?=\d{3}\b)/g, "$1")
    .replace(NOT_QTY, " , ")
    .replace(/[+&]/g, " and ")
    .replace(/#/g, " number ")
    .replace(/(?<=[a-z])-(?=[a-z])/g, " ")
    .replace(new RegExp(`\\b(${ADDRESS}) (?:no\\b\\.?|number\\b)`, "g"), "$1 ")
    .replace(/\(\s*(\d+)\s*(?:pcs?|pieces?)?\s*\)|(?<=\b(?:box|boxes|tray|trays|pack|packs) )of (\d+)\b/g, " pack$1$2 ")
    .replace(new RegExp(`(\\d)(${UNIT})\\b`, "g"), "$1 $2")
    .replace(/\bx(?=\d)/g, "x ")
    .replace(/(?<!\d)\.|\.(?!\d)|[^a-z0-9'.\s]|\n/g, " , ");
  return ` ${text.replace(/\s+/g, " ").trim()} `;
}

/** Keyword fallback for when no model is available or the model fails. Handles the common phrasings only. */
export function ruleParse(messages: string[], catalogue: Product[]): ParsedOrder {
  const items = new Map<string, number>();
  const unavailable = new Set<string>();
  const unclear = new Set<string>();
  const byId = new Map(catalogue.map((p) => [p.id, p]));
  let delivery = false;
  let name: string | null = null;
  let notes: string | null = null;
  const names = catalogue
    .flatMap((p) => [p.name.toLowerCase().replace(/\s*\(.*\)/, ""), ...p.aliases].map((alias) => ({ alias: alias.toLowerCase(), p })))
    .sort((a, b) => b.alias.length - a.alias.length);

  for (const message of messages) {
    let text = normalise(message);
    // After a question about a quantity, the next clear one is the answer: it replaces, it does not add.
    const asked = unclear.size > 0 || [...items.values()].some((q) => q > MAX_QTY);
    const setTo = asked || CORRECTION.test(text);
    for (const { alias, p } of names) text = text.replaceAll(` ${alias} `, () => ` @${p.id} `);
    text = text
      .replace(PACK_AFTER, (all, id: string, unit: string, n: string) => (packSize(byId.get(id)) === n ? ` @${id}${unit} ` : all))
      .replace(/ pack(\d+) @(\S+) /g, (all, n: string, id: string) => (packSize(byId.get(id)) === n ? ` @${id} ` : all))
      .replace(/ pack(\d+) /g, " $1 ");
    const words = text.trim().split(" ");
    const isItem = (i: number) => words[i]?.startsWith("@");

    // Give every quantity to the product after it, or else to the one right before it.
    const qtyOf = new Map<number, number>();
    const loose: { phrase: string[]; start: number; end: number }[] = [];
    for (let start = 0, end = 0; start < words.length; start = Math.max(end, start + 1)) {
      if (!isQty(words[start])) continue;
      end = start + 1;
      while (isQty(words[end])) end++;
      const phrase = words.slice(start, end);
      let next = end;
      while (next < end + 3 && !isItem(next) && words[next] !== "," && words[next] !== "and" && !isQty(words[next])) next++;
      let prev = start - 1;
      while (BETWEEN.test(words[prev] ?? "")) prev--;
      const people = PEOPLE.test(words.slice(end, end + 2).join(" "));
      const touching = isItem(prev) && !qtyOf.has(prev) && !words.slice(prev, start).includes(",");
      let at = -1;
      if (people) at = -1;
      else if (isItem(next)) at = !touching ? next : words[start - 1] === "x" ? prev : -1; // "karak 2 luqaimat" could mean either
      // Across a comma only when the number stands alone: "karak, 60 please", not "karak, 12 Marina Street".
      else if (isItem(prev) && !ONLY_BEFORE_ITEM.test(phrase.join(" ")) && (!words.slice(prev, start).includes(",") || /^(?:and)?$/.test(words[end] ?? "") || BETWEEN.test(words[end]))) at = prev;
      if (at >= 0 && !qtyOf.has(at)) {
        const qty = readQty(phrase);
        // "luqaimat tray 20 pieces" may be the pack or the order.
        const pack = at === prev && words[start - 1] !== "x" && String(qty) === packSize(byId.get(words[at].slice(1)));
        qtyOf.set(at, pack ? NaN : qty);
      } else loose.push({ phrase, start, end });
    }

    const mentioned = new Map<Product, number[]>();
    words.forEach((w, i) => {
      if (!isItem(i)) return;
      const p = byId.get(w.slice(1))!;
      const qtys = mentioned.get(p) ?? [];
      if (qtyOf.has(i)) qtys.push(qtyOf.get(i)!);
      mentioned.set(p, qtys);
    });
    const answered = new Set<string>();
    const adding = setTo && /\b(add|more|extra|another)\b/.test(text);
    for (const [p, qtys] of mentioned) {
      // Named without a number: one, or whatever it already was.
      const qty = qtys.length ? qtys[0] : (items.get(p.id) ?? 1);
      if (!p.active) unavailable.add(p.name);
      else if (RELATIVE.test(text) || (adding && (items.has(p.id) || unclear.has(p.name))) || !Number.isInteger(qty) || qty < 1 || qtys.length > 1) unclear.add(p.name);
      else {
        items.set(p.id, setTo || !qtys.length ? qty : (items.get(p.id) ?? 0) + qty);
        if (qtys.length) answered.add(p.name);
      }
    }

    const correction = !mentioned.size && loose.length === 1 && (setTo || /\b(sorry|no|wait|instead|yes|yeah|ok|okay)\b/.test(text)) && words.every((w) => isQty(w) || CORRECTION_FILLER.test(w));
    if (correction) {
      const qty = readQty(loose[0].phrase);
      const only = new Set([...items.keys(), ...catalogue.filter((p) => unclear.has(p.name)).map((p) => p.id)]);
      if (only.size === 1 && Number.isInteger(qty) && qty >= 1) {
        items.set([...only][0], qty);
        unclear.clear();
      } else unclear.add(`"${loose[0].phrase.join(" ")}"`);
    } else {
      const counted = mentioned.size > 0 && [...mentioned.values()].every((qtys) => qtys.length);
      const isOther = (start: number, end: number) => {
        const before = words.slice(0, start).join(" ");
        const after = words.slice(end).join(" ");
        if (COUNTED.test(words[end] ?? "")) return false;
        if (ADDRESS_NUMBER.test(before) || (TIME.test(before) && readQty(words.slice(start, end)) <= 12)) return true;
        if (mentioned.size && !counted) return false; // it may be the missing quantity
        if (TIME.test(before) || ROOM.test(before) || RANGE_END.test(before) || DELIVERY_PLACE.test(before) || PEOPLE.test(after)) return true;
        if (/\b(?:between|from)$/.test(before) && loose.some((l) => l.start === end + 1)) return true;
        return counted && !LEAD.test(before) && !(words[start - 1] === "to" && isQty(words[start - 2])) && !/^[^,]*@/.test(after);
      };
      const doubts = loose.filter(({ phrase, start, end }) => !ONLY_BEFORE_ITEM.test(phrase.join(" ")) && !isOther(start, end));
      // A clear quantity answers the earlier question about that product, or about a number that belonged to none.
      for (const name of answered) unclear.delete(name);
      if (answered.size && !doubts.length) for (const u of unclear) if (u.startsWith('"')) unclear.delete(u);
      for (const { phrase } of doubts) unclear.add(`"${phrase.join(" ")}"`);
    }
    if (/\b(deliver|delivery|send (it )?to|drop (it )?at|address)\b/.test(text)) delivery = true;
    if (/\b(pick ?up|collect)\b/.test(text)) delivery = false;
    const who = message.match(/\bfor ([A-Z][a-z]+)\b/);
    if (who) name = who[1];
    const area = message.match(/\b(?:deliver(?:ed)?|send it|drop it)\s+(?:to|at|in)\s+([A-Za-z' ]{3,30})/i);
    if (area) notes = `Deliver to ${area[1].trim()}`;
  }
  return {
    kind: items.size || unavailable.size || unclear.size ? "order" : "not_order",
    customer_name: name,
    items: [...items].map(([product_id, qty]) => ({ product_id, qty })),
    unavailable: [...unavailable],
    unknown: [],
    unclear: [...unclear],
    delivery,
    notes,
    parser: "rules",
  };
}
