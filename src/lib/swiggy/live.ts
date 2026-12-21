import "server-only";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { courseOf, cuisineOf } from "../menu/classify";
import type { DrinkKind, MenuItem, Product, Restaurant } from "../types";
import { callTool } from "./mcp";

/**
 * Live Swiggy data through the Food and Instamart MCP servers.
 * Read-only: search, menus and product search. Nothing here places orders.
 */

/**
 * Menus and Instamart need a saved Swiggy address id (coordinates are
 * refused). Uses SWIGGY_ADDRESS_ID if set, else the signed-in account's
 * Pune address, preferring one not tagged Home.
 */
let addressId: string | null = process.env.SWIGGY_ADDRESS_ID ?? null;
async function loc(): Promise<{ addressId: string }> {
  if (addressId) return { addressId };
  const res = await callTool("food", "get_addresses", { pageSize: 10 });
  const all = findArray(res, ["addresses", "items", "results"]);
  const pune = all.filter((a) => /pune/i.test(str(a.addressLine)));
  const pick = pune.find((a) => !/home/i.test(str(a.addressTag))) ?? pune[0] ?? all[0];
  if (!pick) throw new Error("No saved Swiggy address. Add a Pune address in the Swiggy app.");
  addressId = str(pick.id);
  return { addressId };
}

/** One search per cuisine and course the menu builder offers */
const FOOD_QUERIES = ["jain", "north indian", "south indian", "chinese", "biryani", "street food", "rolls", "desserts"];
const MAX_RESTAURANTS = 48;
const RELEVANT = 8; // results kept per search
const DEFAULT_DELIVERY_FEE = 40; // real fee comes from the cart
const DEFAULT_MAX_MEALS = 50; // assumption until restaurants confirm bulk capacity

const SUPPLY_QUERIES: {
  query: string;
  match: RegExp;
  name: string;
  emoji: string;
  /** Units (pieces, or litres) per person */
  perPerson: number;
  kind: "count" | "litre";
  drink?: DrinkKind;
}[] = [
  { query: "paper plates", match: /plate/i, name: "Paper plates", emoji: "🍽️", perPerson: 1, kind: "count" },
  { query: "paper cups", match: /\bcups?\b/i, name: "Paper cups", emoji: "🥤", perPerson: 1, kind: "count" },
  { query: "disposable spoons", match: /spoon/i, name: "Disposable spoons", emoji: "🥄", perPerson: 1, kind: "count" },
  { query: "tissue napkins", match: /napkin|tissue/i, name: "Tissue napkins", emoji: "🧻", perPerson: 1, kind: "count" },
  { query: "packaged drinking water 5 litre", match: /water/i, name: "Drinking water", emoji: "💧", perPerson: 0.25, kind: "litre" },
  // Drinks course: a serving is about 250 ml (200 ml packs for buttermilk, 180 ml for coffee)
  { query: "fruit juice 1 litre", match: /juice/i, name: "Fruit juice", emoji: "🧃", perPerson: 0.25, kind: "litre", drink: "juice" },
  { query: "mango drink", match: /mango/i, name: "Mango drink", emoji: "🥭", perPerson: 0.25, kind: "litre", drink: "juice" },
  { query: "cola 2.25 litre", match: /cola|soft drink|cold drink/i, name: "Cola", emoji: "🥤", perPerson: 0.25, kind: "litre", drink: "soft" },
  { query: "orange soda", match: /orange|soda/i, name: "Orange soda", emoji: "🍊", perPerson: 0.25, kind: "litre", drink: "soft" },
  { query: "masala buttermilk", match: /buttermilk|chaas/i, name: "Buttermilk", emoji: "🥛", perPerson: 0.2, kind: "litre", drink: "buttermilk" },
  { query: "cold coffee", match: /coffee/i, name: "Cold coffee", emoji: "☕", perPerson: 0.18, kind: "litre", drink: "coffee" },
];

const CACHE_TTL = 30 * 60 * 1000;
const SNAPSHOT = path.join(process.env.VERCEL ? "/tmp" : process.cwd(), ".swiggy", "snapshot.json");
let memo: { at: number; restaurants: Restaurant[]; supplies: Product[] } | null = null;

/* ---------- loose readers (the docs give field names, not full shapes) ---------- */

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);
const str = (v: unknown) => (typeof v === "string" ? v : typeof v === "number" ? String(v) : "");
const num = (v: unknown) => (typeof v === "number" ? v : typeof v === "string" ? Number(v.replace(/[^\d.]/g, "")) : NaN);

/** Find the first array of objects under any of these keys, searching depth-first. */
function findArray(o: unknown, keys: string[]): Obj[] {
  if (Array.isArray(o)) {
    for (const x of o) {
      const r = findArray(x, keys);
      if (r.length) return r;
    }
    return [];
  }
  if (!isObj(o)) return [];
  for (const k of keys) if (Array.isArray(o[k]) && (o[k] as unknown[]).some(isObj)) return (o[k] as unknown[]).filter(isObj);
  for (const v of Object.values(o)) {
    const r = findArray(v, keys);
    if (r.length) return r;
  }
  return [];
}

function rupees(v: unknown) {
  const n = num(v);
  if (!Number.isFinite(n)) return NaN;
  return n > 5000 ? n / 100 : n; // some Swiggy payloads use paise
}

const SKIP_RE = /cutlery|packaging|carry bag/i;

function serves(name: string, desc: string) {
  const t = `${name} ${desc}`;
  const m = t.match(/serves?\s*(\d+)/i) ?? t.match(/(\d+)\s*(people|persons|pax)/i);
  if (m) return Math.max(1, Math.min(10, Number(m[1])));
  if (/party pack|family pack|bucket|combo for 4/i.test(t)) return 4;
  if (/combo for 2|for two|duo/i.test(t)) return 2;
  return 1;
}

const CUISINE_ART: [RegExp, string, string][] = [
  [/biryani/i, "🍛", "#f2c38b"],
  [/roll|wrap/i, "🌯", "#f6b98a"],
  [/sandwich|cafe|burger/i, "🥪", "#e8c7a5"],
  [/chinese|asian/i, "🍜", "#f0a983"],
  [/pizza/i, "🍕", "#f3b38f"],
  [/thali|gujarati|jain|rajasthani/i, "🍲", "#f4d9a8"],
  [/street|snack|maharashtrian|chaat/i, "🥙", "#f3d18f"],
];
function art(cuisine: string): [string, string] {
  const hit = CUISINE_ART.find(([re]) => re.test(cuisine));
  return hit ? [hit[1], hit[2]] : ["🍱", "#f1cfa0"];
}

/* ---------- Food ---------- */

const byRating = (a: Obj, b: Obj) =>
  (num(b.avgRating) || 0) - (num(a.avgRating) || 0) || (num(a.distanceKm) || 0) - (num(b.distanceKm) || 0);
const costForTwo = (r: Obj) => rupees(r.costForTwo) || Infinity;

/**
 * For each cuisine search: its first results (Swiggy ranks by relevance and
 * rating) and its cheapest restaurant, since club budgets are often ₹80–120
 * a head. Up to MAX_RESTAURANTS.
 */
async function searchRestaurants(): Promise<Obj[]> {
  const picked = new Map<string, Obj>();
  for (const query of FOOD_QUERIES) {
    try {
      const res = await callTool("food", "search_restaurants", { query, ...(await loc()) });
      const hits = findArray(res, ["restaurants", "results", "items"]).filter((r) => {
        const status = str(r.availabilityStatus).toUpperCase();
        return str(r.id) && (!status || status === "OPEN") && (num(r.avgRating) >= 3.8 || !Number.isFinite(num(r.avgRating)));
      });
      const fresh = hits.filter((r) => !picked.has(str(r.id)));
      const best = fresh.slice(0, RELEVANT);
      const cheapest = [...fresh].sort((a, b) => costForTwo(a) - costForTwo(b) || byRating(a, b))[0];
      for (const r of [...best, cheapest]) if (r && picked.size < MAX_RESTAURANTS) picked.set(str(r.id), r);
    } catch (err) {
      console.warn(`search_restaurants "${query}" failed:`, err);
    }
  }
  return [...picked.values()];
}

/** Category titles that say nothing about the course */
const GENERIC_CAT = /\b(jain|recommended|bestsellers?|popular|top picks|offers|new)\b/i;

function menuItems(menu: unknown, restaurantCuisines: string): (MenuItem & { fromCategory: boolean })[] {
  const out: (MenuItem & { fromCategory: boolean })[] = [];
  const categories = findArray(menu, ["categories", "menu", "sections"]);
  const groups = categories.length ? categories : [{ items: findArray(menu, ["items", "dishes"]) }];
  for (const c of groups) {
    const cat = str(c.name ?? c.title ?? c.category);
    const items = findArray(c, ["items", "dishes", "itemCards"]);
    for (const i of items) {
      const name = str(i.name);
      const price = rupees(i.price ?? i.finalPrice ?? i.defaultPrice);
      if (!name || !Number.isFinite(price) || price <= 0) continue;
      if (i.inStock === false || i.inStock === 0 || SKIP_RE.test(name)) continue;
      const desc = str(i.description);
      const isVeg = i.isVeg === true || i.isVeg === 1 || i.veg === true;
      const jainNamed = /\bjain\b/i.test(name) || /\bjain\b/i.test(cat);
      const nong = /no onion,? (and )?no garlic|without onion,? (and |or )?garlic|no onion no garlic/i.test(`${name} ${desc}`);
      const fromCategory = Boolean(cat) && !GENERIC_CAT.test(cat) && courseOf("", cat).sure;
      const { course, sure } = courseOf(name, GENERIC_CAT.test(cat) ? "" : cat);
      out.push({
        id: str(i.id ?? i.menu_item_id),
        name,
        price: Math.round(price),
        isVeg,
        jain: isVeg && jainNamed ? "tagged" : "no",
        nong,
        description: desc,
        serves: serves(name, desc),
        rating: Number.isFinite(num(i.rating)) ? num(i.rating) : undefined,
        course,
        cuisine: cuisineOf(name, restaurantCuisines),
        guessed: !sure,
        imageUrl: str(i.imageUrl) || undefined,
        fromCategory,
      });
    }
  }
  return out.filter((i) => i.id);
}

async function loadRestaurant(r: Obj): Promise<Restaurant | null> {
  const id = str(r.id);
  const cuisines = Array.isArray(r.cuisines) ? (r.cuisines as unknown[]).map(str).join(", ") : str(r.cuisines);
  const items: (MenuItem & { fromCategory: boolean })[] = [];
  for (const page of [1, 2, 3]) {
    try {
      const menu = await callTool<Obj>("food", "get_restaurant_menu", { restaurantId: id, ...(await loc()), page, pageSize: 8 });
      items.push(...menuItems(menu, cuisines));
      if (menu.hasMore !== true) break;
    } catch (err) {
      console.warn(`get_restaurant_menu ${id} p${page} failed:`, err);
      break;
    }
  }
  if (!items.length) return null;
  const [emoji, hue] = art(`${cuisines} ${str(r.name)}`);
  const eta = num(r.deliveryTimeMinutes);
  return {
    id,
    name: str(r.name).replace(/\s*\(Ad\)\s*$/i, ""),
    cuisine: cuisines,
    rating: num(r.avgRating) || 4,
    ratingCount: str(r.totalRatings ?? r.totalRatingsString),
    area: str(r.areaName),
    distanceKm: num(r.distanceKm) || 0,
    etaMins: Number.isFinite(eta) ? eta : 35,
    deliveryFee: DEFAULT_DELIVERY_FEE,
    costForTwo: Math.round(rupees(r.costForTwo)) || 0,
    maxMealsPerOrder: DEFAULT_MAX_MEALS,
    pureVeg: r.veg === true,
    offer: str(r.offer) || undefined,
    hue,
    emoji,
    imageUrl: str(r.imageUrl) || undefined,
    menu: dedupe(items),
  };
}

/**
 * A dish can appear twice (e.g. "Related to Jain" and "Starters"): keep the
 * Jain tag from one and the course from the section that names a course.
 */
function dedupe(items: (MenuItem & { fromCategory: boolean })[]): MenuItem[] {
  const m = new Map<string, MenuItem & { fromCategory: boolean }>();
  for (const i of items) {
    const prev = m.get(i.id);
    if (!prev) m.set(i.id, i);
    else {
      const jain = prev.jain === "tagged" || i.jain === "tagged" ? "tagged" : prev.jain;
      m.set(i.id, i.fromCategory && !prev.fromCategory ? { ...i, jain } : { ...prev, jain });
    }
  }
  return [...m.values()].map((i) => {
    const out: Partial<MenuItem & { fromCategory: boolean }> = { ...i };
    delete out.fromCategory;
    return out as MenuItem;
  });
}

/* ---------- Instamart ---------- */

function unitsIn(desc: string, kind: "count" | "litre") {
  const t = desc.toLowerCase();
  if (kind === "litre") {
    const l = t.match(/(\d+(?:\.\d+)?)\s*(l|ltr|litre|liter)\b/);
    const ml = t.match(/(\d+)\s*ml/);
    const packs = Number(t.match(/(?:pack of|x)\s*(\d+)/)?.[1] ?? 1);
    return (l ? Number(l[1]) : ml ? Number(ml[1]) / 1000 : 0) * packs;
  }
  const m = t.match(/(\d+)\s*(pcs|pieces|piece|pc|n|units|sheets|plates|cups|spoons|napkins)\b/) ?? t.match(/pack of\s*(\d+)/);
  const times = Number(t.match(/\bx\s*(\d+)\b/)?.[1] ?? 1);
  return m ? Number(m[1]) * times : 0;
}

async function searchSupplies(): Promise<Product[]> {
  const out: Product[] = [];
  for (const s of SUPPLY_QUERIES) {
    try {
      const res = await callTool("im", "search_products", { query: s.query, ...(await loc()) });
      let best: { p: Product; perUnit: number } | null = null;
      for (const prod of findArray(res, ["products", "items", "results"])) {
        if (!s.match.test(str(prod.displayName)) || /foil|wrap/i.test(str(prod.displayName))) continue;
        if (prod.inStock === false || prod.isAvail === false) continue;
        const variations = findArray(prod, ["variations", "variants"]);
        for (const v of variations.length ? variations : [prod]) {
          const desc = str(v.quantityDescription ?? prod.quantityDescription);
          const units = unitsIn(`${desc} ${str(prod.displayName)}`, s.kind);
          const priceObj = isObj(v.price) ? v.price : {};
          const price = rupees(priceObj.offerPrice ?? priceObj.mrp ?? v.price);
          if (!units || !Number.isFinite(price) || price <= 0) continue;
          const people = units / s.perPerson;
          const perUnit = price / people;
          if (!best || perUnit < best.perUnit) {
            best = {
              perUnit,
              p: {
                id: str(v.spinId ?? v.skuId ?? prod.productId),
                name: str(prod.displayName) || s.name,
                packLabel: desc || `${units}`,
                price: Math.round(price),
                unitsPerPack: Math.max(1, Math.floor(people + 1e-9)),
                perPerson: 1,
                emoji: s.emoji,
                imageUrl: str(v.imageUrl ?? prod.imageUrl) || undefined,
                category: s.drink ? "drink" : "supply",
                drinkKind: s.drink,
              },
            };
          }
        }
      }
      if (best) out.push(best.p);
    } catch (err) {
      console.warn(`search_products "${s.query}" failed:`, err);
    }
  }
  return out;
}

const EMOJI: [RegExp, string][] = [
  [/plate/i, "🍽️"], [/bowl/i, "🥣"], [/cup|glass/i, "🥤"], [/spoon|fork|cutlery/i, "🥄"], [/napkin|tissue|wipe/i, "🧻"],
  [/water/i, "💧"], [/juice/i, "🧃"], [/coffee/i, "☕"], [/buttermilk|chaas|lassi/i, "🥛"], [/cola|soda|soft drink|can/i, "🥤"],
  [/ice/i, "🧊"], [/chips|namkeen|snack/i, "🥔"], [/biscuit|cookie/i, "🍪"], [/cake/i, "🎂"],
];

/**
 * Instamart search for the organiser (Instamart MCP search_products).
 * Plates, cups, water and drinks are sized per person like the planned
 * supplies; anything else starts at one pack.
 */
export async function searchInstamart(query: string): Promise<Product[]> {
  const res = await callTool("im", "search_products", { query, ...(await loc()) });
  const out: Product[] = [];
  for (const prod of findArray(res, ["products", "items", "results"])) {
    if (prod.inStock === false || prod.isAvail === false) continue;
    const name = str(prod.displayName);
    const variations = findArray(prod, ["variations", "variants"]);
    const v = (variations.length ? variations : [prod]).find((x) => x.isInStockAndAvailable !== false) ?? prod;
    const desc = str(v.quantityDescription ?? prod.quantityDescription);
    const priceObj = isObj(v.price) ? v.price : {};
    const price = rupees(priceObj.offerPrice ?? priceObj.mrp ?? v.price);
    if (!name || !Number.isFinite(price) || price <= 0) continue;
    const known = SUPPLY_QUERIES.find((s) => s.match.test(name));
    const units = known ? unitsIn(`${desc} ${name}`, known.kind) : 0;
    const sized = known && units > 0;
    out.push({
      id: str(v.spinId ?? v.skuId ?? prod.productId),
      name,
      packLabel: desc || "1 pack",
      price: Math.round(price),
      unitsPerPack: sized ? Math.max(1, Math.floor(units / known.perPerson + 1e-9)) : 1,
      perPerson: sized ? 1 : 0,
      emoji: known?.emoji ?? EMOJI.find(([re]) => re.test(name))?.[1] ?? "🛒",
      imageUrl: str(v.imageUrl ?? prod.imageUrl) || undefined,
      category: known ? (known.drink ? "drink" : "supply") : "other",
      drinkKind: known?.drink,
    });
  }
  return out;
}

/* ---------- cache + snapshot ---------- */

async function readSnapshot() {
  try {
    return JSON.parse(await readFile(SNAPSHOT, "utf8")) as { at: number; restaurants: Restaurant[]; supplies: Product[] };
  } catch {
    return null;
  }
}

/**
 * Restaurants (with menus) and supplies near the venue. Cached for 30
 * minutes, and saved as a snapshot the demo can replay if Swiggy is down.
 */
export async function loadLive(): Promise<{ restaurants: Restaurant[]; supplies: Product[]; replay: boolean }> {
  if (memo && Date.now() - memo.at < CACHE_TTL) return { ...structuredClone(memo), replay: false };
  try {
    const found = await searchRestaurants();
    const restaurants: Restaurant[] = [];
    for (const r of found) {
      const full = await loadRestaurant(r);
      if (full) restaurants.push(full);
    }
    const supplies = await searchSupplies();
    if (restaurants.length === 0) throw new Error("No open restaurants with menus found");
    memo = { at: Date.now(), restaurants, supplies };
    // Best effort: a read-only disk must not fail the plan.
    await mkdir(path.dirname(SNAPSHOT), { recursive: true })
      .then(() => writeFile(SNAPSHOT, JSON.stringify(memo, null, 2)))
      .catch((err) => console.warn("Snapshot not saved:", err));
    return { ...structuredClone(memo), replay: false };
  } catch (err) {
    const snap = await readSnapshot();
    if (snap) {
      console.warn("Live Swiggy load failed, replaying snapshot:", err);
      return { restaurants: snap.restaurants, supplies: snap.supplies, replay: true };
    }
    throw err;
  }
}
