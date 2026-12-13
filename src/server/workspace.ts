import { randomUUID } from "node:crypto";
import { db, tx, type Db } from "./db";
import type { Product } from "./lib/money";

export const MERCHANT_NAME = "Saffron & Sesame Bakehouse";

/** Synthetic catalogue for a home bakery that sells through Instagram and WhatsApp in Dubai. Prices include VAT. */
export const SEED_CATALOGUE: Product[] = [
  { id: "date-cookies", name: "Date cookie box (12)", price_fils: 4800, active: true, aliases: ["date cookies", "date cookie", "cookies with dates", "tamr cookies"] },
  { id: "maamoul", name: "Pistachio maamoul box (9)", price_fils: 6500, active: true, aliases: ["maamoul", "mamoul", "pistachio maamoul"] },
  { id: "kunafa-cheesecake", name: "Kunafa cheesecake", price_fils: 9500, active: true, aliases: ["kunafa", "knafeh", "kunafa cake", "cheesecake"] },
  { id: "luqaimat", name: "Luqaimat tray (20)", price_fils: 4000, active: true, aliases: ["luqaimat", "lugaimat", "dumplings"] },
  { id: "saffron-milk-cake", name: "Saffron milk cake", price_fils: 11000, active: true, aliases: ["milk cake", "saffron cake", "tres leches"] },
  { id: "karak", name: "Karak chai bottle (500 ml)", price_fils: 1800, active: true, aliases: ["karak", "chai", "karak tea", "tea"] },
  { id: "sourdough", name: "Za'atar sourdough loaf", price_fils: 3200, active: true, aliases: ["sourdough", "bread", "zaatar loaf", "loaf"] },
  { id: "choc-cookies", name: "Brown butter chocolate cookies (6)", price_fils: 4500, active: true, aliases: ["chocolate cookies", "choc chip", "chocolate chip cookies"] },
  { id: "rose-cake", name: "Rose & cardamom celebration cake", price_fils: 26000, active: false, aliases: ["rose cake", "cardamom cake", "celebration cake", "birthday cake"] },
];

export async function ensureWorkspace(id: string): Promise<void> {
  const pool = await db();
  const found = await pool.query("select 1 from workspaces where id = $1", [id]);
  if (found.rowCount) return;
  await tx(async (c) => {
    const ins = await c.query("insert into workspaces (id, merchant_name) values ($1, $2) on conflict do nothing", [id, MERCHANT_NAME]);
    if (!ins.rowCount) return;
    for (const p of SEED_CATALOGUE) {
      await c.query(
        "insert into products (id, workspace_id, name, aliases, price_fils, active) values ($1,$2,$3,$4,$5,$6)",
        [p.id, id, p.name, p.aliases, p.price_fils, p.active],
      );
    }
    await c.query("insert into messages (workspace_id, author, body) values ($1, 'system', $2)", [
      id,
      "This is a simulated customer chat. Type as the customer, or pick a sample message below.",
    ]);
  });
}

export async function catalogue(c: Db, workspaceId: string): Promise<Product[]> {
  const r = await c.query("select id, name, aliases, price_fils, active from products where workspace_id = $1 order by price_fils", [workspaceId]);
  return r.rows;
}

export const newWorkspaceId = () => randomUUID();
