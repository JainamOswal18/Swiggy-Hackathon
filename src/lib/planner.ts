import type {
  DietGroup,
  EventInput,
  MenuItem,
  Plan,
  PlanLine,
  PlanResult,
  Product,
  Restaurant,
  RestaurantOrder,
  SuppliesOrder,
} from "./types";

/**
 * Deterministic food planner. The LLM agent decides what is uncertain
 * (Jain inference, allergy notes, item fit); all arithmetic and budget
 * checks happen here so a plan never goes over budget by mistake.
 */

export const PLATFORM_FEE = 10;
export const GST_RATE = 0.05;
export const INSTAMART_HANDLING_FEE = 15;
export const MAX_RESTAURANTS = 5;

const GROUP_ORDER: DietGroup[] = ["jain", "nonveg", "veg"];
export const GROUP_LABEL: Record<DietGroup, string> = {
  jain: "Jain",
  veg: "Veg",
  nonveg: "Non-veg",
};

type ItemMode = "rated" | "cheap" | "cheap-fallback";
const MODES: ItemMode[] = ["rated", "cheap", "cheap-fallback"];
/** Restaurants per plan we search over; the hard cap stays MAX_RESTAURANTS. */
const SEARCH_MAX_RESTAURANTS = 4;

const perPerson = (i: MenuItem) => i.price / i.serves;

function fits(item: MenuItem, group: DietGroup, allowFallback: boolean) {
  if (group === "jain") return item.isVeg && item.jain !== "no";
  if (group === "veg") return item.isVeg;
  return !item.isVeg || allowFallback;
}

function pickItem(r: Restaurant, group: DietGroup, mode: ItemMode, kind: "main" | "side") {
  const pool = r.menu.filter((i) => i.kind === kind);
  const preferred = pool.filter((i) => fits(i, group, false));
  const candidates =
    preferred.length > 0 || mode !== "cheap-fallback"
      ? preferred
      : pool.filter((i) => fits(i, group, true));
  if (candidates.length === 0) return null;
  const sorted = [...candidates].sort((a, b) =>
    mode === "rated"
      ? (b.rating ?? 0) - (a.rating ?? 0) || perPerson(a) - perPerson(b)
      : perPerson(a) - perPerson(b) || (b.rating ?? 0) - (a.rating ?? 0),
  );
  // Prefer items the restaurant tags as Jain over inferred ones.
  if (group === "jain") {
    const tagged = sorted.find((i) => i.jain === "tagged");
    if (tagged && (mode === "rated" || perPerson(tagged) <= perPerson(sorted[0]) * 1.25)) return tagged;
  }
  return sorted[0];
}

function cheapestMain(r: Restaurant) {
  return Math.min(...r.menu.filter((i) => i.kind === "main").map(perPerson));
}

function subsets<T>(xs: T[], max: number): T[][] {
  const out: T[][] = [];
  const walk = (start: number, cur: T[]) => {
    if (cur.length > 0) out.push(cur);
    if (cur.length === max) return;
    for (let i = start; i < xs.length; i++) walk(i + 1, [...cur, xs[i]]);
  };
  walk(0, []);
  return out;
}

export function sizeSupplies(headcount: number, products: Product[]): SuppliesOrder {
  const lines = products.map((p) => {
    const qty = Math.ceil((headcount * p.perPerson) / p.unitsPerPack);
    return {
      productId: p.id,
      name: p.name,
      packLabel: p.packLabel,
      emoji: p.emoji,
      qty,
      unitPrice: p.price,
      total: qty * p.price,
    };
  });
  const itemTotal = lines.reduce((s, l) => s + l.total, 0);
  return { lines, itemTotal, handlingFee: INSTAMART_HANDLING_FEE, total: itemTotal + INSTAMART_HANDLING_FEE };
}

function line(item: MenuItem, group: DietGroup, people: number, fallback: boolean): PlanLine {
  const qty = Math.ceil(people / item.serves);
  return {
    itemId: item.id,
    name: item.name,
    group,
    kind: item.kind,
    qty,
    unitPrice: item.price,
    total: qty * item.price,
    people,
    isVeg: item.isVeg,
    jain: item.jain,
    nong: item.nong,
    fallback,
  };
}

export function priceOrder(r: Restaurant, lines: PlanLine[]): RestaurantOrder {
  const itemTotal = lines.reduce((s, l) => s + l.total, 0);
  const gst = Math.round(itemTotal * GST_RATE);
  return {
    restaurantId: r.id,
    restaurantName: r.name,
    rating: r.rating,
    etaMins: r.etaMins,
    emoji: r.emoji,
    hue: r.hue,
    imageUrl: r.imageUrl,
    lines,
    itemTotal,
    deliveryFee: r.deliveryFee,
    platformFee: PLATFORM_FEE,
    gst,
    total: itemTotal + r.deliveryFee + PLATFORM_FEE + gst,
  };
}

function totalOf(orders: RestaurantOrder[], supplies: SuppliesOrder | null) {
  return orders.reduce((s, o) => s + o.total, 0) + (supplies?.total ?? 0);
}

/** Allocate every diet group to restaurants. Returns null if it can't. */
function allocate(
  ordered: Restaurant[],
  diet: Record<DietGroup, number>,
  mode: ItemMode,
): Map<string, PlanLine[]> | null {
  const byRestaurant = new Map<string, PlanLine[]>();
  const meals = new Map<string, number>();
  for (const group of GROUP_ORDER) {
    let remaining = diet[group];
    for (const r of ordered) {
      if (remaining <= 0) break;
      if (!byRestaurant.has(r.id) && byRestaurant.size >= MAX_RESTAURANTS) continue;
      const item = pickItem(r, group, mode, "main");
      if (!item) continue;
      const room = r.maxMealsPerOrder - (meals.get(r.id) ?? 0);
      const take = Math.min(remaining, room);
      if (take <= 0) continue;
      const fallback = group === "nonveg" && item.isVeg;
      byRestaurant.set(r.id, [...(byRestaurant.get(r.id) ?? []), line(item, group, take, fallback)]);
      meals.set(r.id, (meals.get(r.id) ?? 0) + take);
      remaining -= take;
    }
    if (remaining > 0) return null;
  }
  return byRestaurant;
}

/** Spend what's left on a side or dessert, biggest groups first. */
function addSides(
  rs: Map<string, Restaurant>,
  byRestaurant: Map<string, PlanLine[]>,
  leftover: number,
) {
  const mains = [...byRestaurant.entries()]
    .flatMap(([rid, ls]) => ls.map((l) => ({ rid, l })))
    .sort((a, b) => b.l.people - a.l.people);
  for (const { rid, l } of mains) {
    const r = rs.get(rid)!;
    const side = pickItem(r, l.group, "rated", "side");
    if (!side) continue;
    const add = line(side, l.group, l.people, false);
    const cost = Math.round(add.total * (1 + GST_RATE));
    if (cost <= leftover) {
      byRestaurant.get(rid)!.push(add);
      leftover -= cost;
    }
  }
}

interface Candidate {
  alloc: Map<string, PlanLine[]>;
  total: number;
  restaurants: number;
  /** Item rating weighted by people served */
  quality: number;
  usesFallback: boolean;
  /** People given Jain items that are only inferred, not tagged */
  inferred: number;
  sig: string;
}

function toOrders(rmap: Map<string, Restaurant>, alloc: Map<string, PlanLine[]>) {
  return [...alloc.entries()].map(([rid, ls]) => priceOrder(rmap.get(rid)!, ls));
}

function cloneAlloc(a: Map<string, PlanLine[]>) {
  return new Map([...a.entries()].map(([k, v]) => [k, v.map((l) => ({ ...l }))]));
}

export function buildPlans(
  event: EventInput,
  restaurants: Restaurant[],
  products: Product[],
): PlanResult {
  const headcount = event.diet.jain + event.diet.veg + event.diet.nonveg;
  const budget = headcount * event.budgetPerHead;
  const supplies = event.supplies ? sizeSupplies(headcount, products) : null;
  const rmap = new Map(restaurants.map((r) => [r.id, r]));
  const itemRating = new Map(restaurants.flatMap((r) => r.menu.map((i) => [i.id, i.rating ?? r.rating])));

  // 1. Try every set of up to SEARCH_MAX_RESTAURANTS restaurants, at each
  //    item mode, and keep the allocations that fit the budget.
  const feasible = new Map<string, Candidate>();
  let minTotal = Infinity;
  for (const set of subsets(restaurants, Math.min(SEARCH_MAX_RESTAURANTS, MAX_RESTAURANTS))) {
    for (const mode of MODES) {
      const ordered = [...set].sort((a, b) =>
        mode === "rated" ? b.rating - a.rating : cheapestMain(a) - cheapestMain(b),
      );
      const alloc = allocate(ordered, event.diet, mode);
      if (!alloc) continue;
      const total = totalOf(toOrders(rmap, alloc), supplies);
      minTotal = Math.min(minTotal, total);
      if (total > budget) continue;
      const lines = [...alloc.values()].flat();
      const sig = [...alloc.entries()]
        .map(([rid, ls]) => rid + ":" + ls.map((l) => `${l.itemId}x${l.qty}`).join(","))
        .sort()
        .join("|");
      if (feasible.has(sig)) continue;
      feasible.set(sig, {
        alloc,
        total,
        restaurants: alloc.size,
        quality: lines.reduce((s, l) => s + (itemRating.get(l.itemId) ?? 0) * l.people, 0) / headcount,
        usesFallback: lines.some((l) => l.fallback),
        inferred: lines.filter((l) => l.group === "jain" && l.jain === "inferred").reduce((s, l) => s + l.people, 0),
        sig,
      });
    }
  }

  if (feasible.size > 0) {
    const all = [...feasible.values()];
    const picks: { id: string; label: string; c: Candidate; sides: boolean }[] = [];
    const used = new Set<string>();
    const choose = (id: string, label: string, sides: boolean, cmp: (a: Candidate, b: Candidate) => number) => {
      const c = [...all].sort(cmp).find((x) => !used.has(x.sig));
      if (!c) return;
      used.add(c.sig);
      picks.push({ id, label, c, sides });
    };
    const fb = (a: Candidate, b: Candidate) => Number(a.usesFallback) - Number(b.usesFallback);
    const inf = (a: Candidate, b: Candidate) => a.inferred - b.inferred;
    choose("value", "Best value", false, (a, b) => a.total - b.total || b.quality - a.quality);
    choose("fewest", "Fewest restaurants", true, (a, b) => fb(a, b) || a.restaurants - b.restaurants || inf(a, b) || b.quality - a.quality);
    choose("rated", "Top rated", true, (a, b) => fb(a, b) || inf(a, b) || b.quality - a.quality || a.restaurants - b.restaurants);
    const rank = { fewest: 0, rated: 1, value: 2 } as Record<string, number>;
    picks.sort((a, b) => rank[a.id] - rank[b.id]);

    // 2. Plans other than "Best value" spend what's left on sides.
    const plans: Plan[] = picks.map(({ id, label, c, sides }) => {
      const alloc = cloneAlloc(c.alloc);
      if (sides) addSides(rmap, alloc, budget - c.total);
      const orders = toOrders(rmap, alloc).sort((a, b) => b.total - a.total);
      const total = totalOf(orders, supplies);
      const notes: string[] = [];
      if (c.usesFallback) notes.push("Some of the non-veg group get veg items to stay within budget.");
      if (orders.length > 1) notes.push(`${orders.length} restaurants deliver separately.`);
      if (!sides && budget - total > 0) notes.push(`Leaves ₹${(budget - total).toLocaleString("en-IN")} unspent.`);
      const confirm = orders.flatMap((o) =>
        o.lines
          .filter((l) => l.group === "jain" && l.jain === "inferred")
          .map((l) => `${l.name} (${o.restaurantName})`),
      );
      return { id, label, orders, supplies, total, budget, perHead: Math.round(total / headcount), notes, confirm };
    });
    return { ok: true, budget, plans };
  }

  if (!Number.isFinite(minTotal)) minTotal = budget * 2;
  const costPerHead = minTotal / headcount;
  return {
    ok: false,
    budget,
    minTotal,
    shortBy: minTotal - budget,
    suggestBudgetPerHead: Math.ceil(costPerHead / 5) * 5,
    suggestHeadcount: Math.floor(budget / costPerHead),
  };
}
