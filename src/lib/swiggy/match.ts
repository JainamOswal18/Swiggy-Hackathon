import type { Product } from "../types";

/** Products matching every search word (at a word start); else any word. "drinks" lists all drinks. */
export function matchProducts(products: Product[], words: string[], drinks: boolean): Product[] {
  if (drinks) {
    // "mango drink" → mango drinks; "cold drinks" / "soft drinks" → every drink
    const named = words.filter((w) => !/^(cold|soft)$/i.test(w));
    const hit = named.length ? matchProducts(products, named, false).filter((p) => p.category === "drink") : [];
    return hit.length ? hit : products.filter((p) => p.category === "drink");
  }
  const res = words.map((w) => new RegExp(`\\b${w.toLowerCase().replace(/s$/, "").replace(/[^a-z0-9]/g, "")}`));
  const hits = (p: Product) => res.filter((re) => re.test(p.name.toLowerCase())).length;
  const all = products.filter((p) => res.length > 0 && hits(p) === res.length);
  return all.length ? all : products.filter((p) => hits(p) > 0);
}
