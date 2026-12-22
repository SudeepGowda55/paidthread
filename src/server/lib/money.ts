export const MIN_AMOUNT_FILS = 200; // Ziina's minimum payment is 2 AED.

export function formatAed(fils: number): string {
  return `AED ${(fils / 100).toLocaleString("en-AE", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export interface Product {
  id: string;
  name: string;
  price_fils: number;
  active: boolean;
  aliases: string[];
}

export interface LineItem {
  product_id: string;
  name: string;
  qty: number;
  unit_fils: number;
  line_fils: number;
}

export interface Priced {
  items: LineItem[];
  subtotal_fils: number;
  delivery_fils: number;
  amount_fils: number;
}

export const DELIVERY_FILS = 1500;
export const FREE_DELIVERY_FROM_FILS = 20000;
export const MAX_QTY = 50; // of one item; above this chat.ts asks the merchant first

/** Prices always come from the catalogue. The model only says which products and how many. */
export function priceOrder(
  catalogue: Product[],
  lines: { product_id: string; qty: number }[],
  delivery: boolean,
): Priced {
  const byId = new Map(catalogue.map((p) => [p.id, p]));
  const merged = new Map<string, number>();
  for (const l of lines) merged.set(l.product_id, (merged.get(l.product_id) ?? 0) + l.qty);
  const items: LineItem[] = [];
  for (const [id, qty] of merged) {
    const p = byId.get(id);
    if (!p || !p.active) throw new Error(`Unknown or unavailable product: ${id}`);
    if (!Number.isInteger(qty) || qty < 1 || qty > MAX_QTY) throw new Error(`Bad quantity for ${p.name}: ${qty}`);
    items.push({ product_id: id, name: p.name, qty, unit_fils: p.price_fils, line_fils: p.price_fils * qty });
  }
  const subtotal = items.reduce((s, i) => s + i.line_fils, 0);
  const deliveryFils = delivery && subtotal < FREE_DELIVERY_FROM_FILS ? DELIVERY_FILS : 0;
  return { items, subtotal_fils: subtotal, delivery_fils: deliveryFils, amount_fils: subtotal + deliveryFils };
}
