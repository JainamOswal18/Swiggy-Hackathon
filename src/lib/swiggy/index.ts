import "server-only";
import type { Product, Restaurant } from "../types";
import { getAccessToken } from "./auth";
import { loadLive } from "./live";
import { RESTAURANTS, SUPPLIES } from "./mock-data";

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
    const supplies = live.supplies.length >= 3 ? live.supplies : sample.supplies;
    return { restaurants: live.restaurants, supplies, source: live.replay ? "replay" : "live" };
  } catch (err) {
    return { ...sample, source: "sample", error: String(err) };
  }
}
