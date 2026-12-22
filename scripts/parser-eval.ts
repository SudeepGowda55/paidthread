/**
 * Order-parser evaluation on 30 synthetic chat orders with planted answers.
 * A case counts as right only if every product and quantity matches exactly and the delivery flag is right.
 *
 *   npx tsx scripts/parser-eval.ts      (needs GROQ_API_KEY for the model column)
 */
import { readFileSync, writeFileSync } from "node:fs";
import { parseOrder, ruleParse } from "../src/server/parser/order-parser";
import { SEED_CATALOGUE } from "../src/server/workspace";

type Want = { items: Record<string, number>; delivery: boolean; unavailable?: boolean };
const CASES: [string[], Want][] = [
  [["Hi! 2 boxes of date cookies and a karak for Ahmed, deliver to Marina please"], { items: { "date-cookies": 2, karak: 1 }, delivery: true }],
  [["Can I get one kunafa cheesecake and 3 karak? I'll pick up at 6"], { items: { "kunafa-cheesecake": 1, karak: 3 }, delivery: false }],
  [["salam, need a dozen luqaimat trays for an office iftar, deliver to Business Bay"], { items: { luqaimat: 12 }, delivery: true }],
  [["2 sourdough and 2 choc chip cookies pls", "send to JLT cluster D"], { items: { sourdough: 2, "choc-cookies": 2 }, delivery: true }],
  [["one saffron milk cake for my mum's birthday, collect tomorrow"], { items: { "saffron-milk-cake": 1 }, delivery: false }],
  [["3 maamoul boxes", "actually make it 4"], { items: { maamoul: 4 }, delivery: false }],
  [["I want the rose cake for Friday"], { items: {}, delivery: false, unavailable: true }],
  [["a couple of karak and a loaf of the zaatar bread, I'm in Al Barsha, can you deliver?"], { items: { karak: 2, sourdough: 1 }, delivery: true }],
  [["Do you deliver to Sharjah?"], { items: {}, delivery: false }],
  [["half a dozen karak bottles for the team, pickup"], { items: { karak: 6 }, delivery: false }],
  [["kunafa x2, date cookies x1, deliver Downtown"], { items: { "kunafa-cheesecake": 2, "date-cookies": 1 }, delivery: true }],
  [["hey can i order brown butter cookies, 2 boxes"], { items: { "choc-cookies": 2 }, delivery: false }],
  [["1 milk cake + 1 kunafa cheesecake for Layla, deliver to Jumeirah 1"], { items: { "saffron-milk-cake": 1, "kunafa-cheesecake": 1 }, delivery: true }],
  [["two trays of luqaimat", "and no wait, add 2 karak too", "pick up"], { items: { luqaimat: 2, karak: 2 }, delivery: false }],
  [["Could you send 5 boxes of mamoul to my office in DIFC?"], { items: { maamoul: 5 }, delivery: true }],
  [["One date cookie box please"], { items: { "date-cookies": 1 }, delivery: false }],
  [["3 karak, 1 sourdough, 1 kunafa. Address: Villa 12, Arabian Ranches"], { items: { karak: 3, sourdough: 1, "kunafa-cheesecake": 1 }, delivery: true }],
  [["the celebration cake with rose and cardamom, and 2 karak"], { items: { karak: 2 }, delivery: false, unavailable: true }],
  [["4 chai bottles to Dubai Marina please"], { items: { karak: 4 }, delivery: true }],
  [["Thanks for yesterday, the cookies were great!"], { items: {}, delivery: false }],
  [["need 2 kunafa cakes for Saturday, I'll collect"], { items: { "kunafa-cheesecake": 2 }, delivery: false }],
  [["10 date cookie boxes for a wedding, deliver to Al Quoz warehouse 7"], { items: { "date-cookies": 10 }, delivery: true }],
  [["one tres leches saffron please, and one pistachio maamoul"], { items: { "saffron-milk-cake": 1, maamoul: 1 }, delivery: false }],
  [["Order: luqaimat 1, karak 1. Delivery to Mirdif"], { items: { luqaimat: 1, karak: 1 }, delivery: true }],
  [["2 sourdough loaves", "sorry, 3", "deliver to Palm Jumeirah"], { items: { sourdough: 3 }, delivery: true }],
  [["Can I get 2 boxes of the chocolate cookies and 2 of the date ones for Omar"], { items: { "choc-cookies": 2, "date-cookies": 2 }, delivery: false }],
  [["send a kunafa cheesecake to my sister in Silicon Oasis, I'll pay"], { items: { "kunafa-cheesecake": 1 }, delivery: true }],
  [["what's the price of the milk cake?"], { items: {}, delivery: false }],
  [["3 karak and 3 luqaimat, pickup at 5 pm"], { items: { karak: 3, luqaimat: 3 }, delivery: false }],
  [["one of everything except bread, pick up"], { items: { "date-cookies": 1, maamoul: 1, "kunafa-cheesecake": 1, luqaimat: 1, "saffron-milk-cake": 1, karak: 1, "choc-cookies": 1 }, delivery: false, unavailable: true }],
];

function score(parsed: { items: { product_id: string; qty: number }[]; delivery: boolean; unavailable: string[]; unclear: string[] }, want: Want) {
  const got = Object.fromEntries(parsed.items.map((i) => [i.product_id, i.qty]));
  const itemsOk = JSON.stringify(Object.entries(got).sort()) === JSON.stringify(Object.entries(want.items).sort());
  const deliveryOk = Object.keys(want.items).length === 0 || parsed.delivery === want.delivery;
  const soldOutOk = !want.unavailable || parsed.unavailable.length > 0;
  return itemsOk && deliveryOk && soldOutOk && parsed.unclear.length === 0; // asking about the quantity is not a right answer
}

async function main() {
const out: Record<string, { right: number; of: number; misses: string[] }> = {};
for (const [name, run] of [
  ["rules", async (m: string[]) => ruleParse(m, SEED_CATALOGUE)],
  ["model", async (m: string[]) => {
    // Free-tier tokens per minute are low: pace the calls and wait out a 429 instead of scoring the fallback.
    for (let attempt = 0; attempt < 4; attempt++) {
      await new Promise((r) => setTimeout(r, attempt ? 20_000 : 2_500));
      const parsed = await parseOrder(m, SEED_CATALOGUE, true);
      if (parsed.parser !== "rules") return parsed;
    }
    return parseOrder(m, SEED_CATALOGUE, true);
  }],
] as const) {
  if (name === "model" && !process.env.GROQ_API_KEY && !process.env.MISTRAL_API_KEY) continue;
  const r = { right: 0, of: CASES.length, misses: [] as string[] };
  for (const [messages, want] of CASES) {
    const parsed = await run(messages);
    if (name === "model" && parsed.parser === "rules") throw new Error("model call failed and fell back to rules");
    if (name === "model" && process.env.LLM_MODEL && !parsed.parser.endsWith(process.env.LLM_MODEL)) throw new Error(`answered by ${parsed.parser}`);
    if (score(parsed, want)) r.right++;
    else r.misses.push(messages.join(" / "));
  }
  out[name === "model" ? `model (${process.env.LLM_PROVIDER ?? "groq"}:${process.env.LLM_MODEL ?? "openai/gpt-oss-20b"})` : name] = r;
}
console.log(JSON.stringify(out, null, 2));
if (process.env.OUT) writeFileSync(process.env.OUT, JSON.stringify(out, null, 2) + "\n");
if (process.env.MERGE) {
  const prev = JSON.parse(readFileSync(process.env.MERGE, "utf8"));
  writeFileSync(process.env.MERGE, JSON.stringify({ ...prev, ...out }, null, 2) + "\n");
}
}

main();
