import "server-only";
import type { Product, Restaurant } from "../types";
import { getAccessToken } from "./auth";
import { loadLive, searchInstamart } from "./live";
import { INSTAMART_CATALOG, RESTAURANTS, SUPPLIES } from "./mock-data";
import { matchProducts } from "./match";

export type DataSource = "live" | "replay" | "sample";

/**
 * Restaurants (with menus) and Instamart supplies near the venue.
 * Live from the Swiggy MCP servers when signed in; a saved snapshot if
 * Swiggy is down; sample data otherwise.
 */
export async function loadSwiggyData(): Promise<{
  restaurants: Restaurant[];
  supplies: Product[];
  source: DataSource;
  error?: string;
}> {
  const sample = { restaurants: structuredClone(RESTAURANTS), supplies: structuredClone(SUPPLIES) };
  if (!(await getAccessToken())) return { ...sample, source: "sample" };
  try {
    const live = await loadLive();
    // Live supplies can miss a product; fill gaps from the sample list.
    const liveSupply = live.supplies.filter((p) => p.category !== "drink");
    const liveDrinks = live.supplies.filter((p) => p.category === "drink");
    const supplies = [
      ...(liveSupply.length >= 3 ? liveSupply : sample.supplies.filter((p) => p.category !== "drink")),
      ...(liveDrinks.length ? liveDrinks : sample.supplies.filter((p) => p.category === "drink")),
    ];
    return { restaurants: live.restaurants, supplies, source: live.replay ? "replay" : "live" };
  } catch (err) {
    return { ...sample, source: "sample", error: String(err) };
  }
}

/** Search Instamart: the MCP when signed in, else the sample catalogue. */
export async function searchInstamartProducts(query: string): Promise<{ products: Product[]; source: DataSource }> {
  const q = query.trim().slice(0, 60);
  if (!q) return { products: [], source: "sample" };
  if (await getAccessToken()) {
    try {
      return { products: (await searchInstamart(q)).slice(0, 20), source: "live" };
    } catch (err) {
      console.warn("Instamart search failed, using the sample catalogue:", err);
    }
  }
  const words = q.toLowerCase().split(/\s+/).filter((w) => w.length > 2);
  const drinks = /\b(drinks?|beverages?)\b/i.test(q);
  const products = matchProducts(INSTAMART_CATALOG, words, drinks).map((p) => ({ ...p, perPerson: p.category === "other" ? 0 : p.perPerson }));
  return { products: structuredClone(products), source: "sample" };
}
