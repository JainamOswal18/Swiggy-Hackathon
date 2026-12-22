import { GROUP_LABEL, INSTAMART_HANDLING_FEE, MAX_RESTAURANTS, perServing, priceOrder, sizeSupplies } from "../planner";
import {
  COURSES,
  type Course,
  type CourseOption,
  type CourseSpec,
  type CourseView,
  type Cuisine,
  type DietGroup,
  type DishPick,
  type DrinkKind,
  type EventInput,
  type MenuItem,
  type MenuOp,
  type MenuPrefs,
  type MenuResult,
  type MenuSpec,
  type Plan,
  type PlanLine,
  type Product,
  type Restaurant,
  type SuppliesLine,
  type Suggestion,
} from "../types";
import { COURSE_LABEL, CUISINE_LABEL } from "./classify";

/**
 * Menu solver. The organiser says what to serve (courses, cuisines, diet
 * rules); this picks a restaurant and dishes for every course, keeps what
 * the organiser locked, and checks the whole thing against the budget,
 * including delivery, platform fees, GST and Instamart. Plain code, so
 * every total is exact.
 */

/** Portion of a full serving each guest gets */
export const SHARE: Record<Course, number> = { soup: 1, starter: 1 / 3, main: 1, dessert: 1, drink: 1 };
/** Courses where non-veg guests get their own dish */
const SPLIT: Course[] = ["soup", "starter", "main"];
const MAX_PRIMARY = 4;
const GROUPS: DietGroup[] = ["jain", "veg", "nonveg"];

export interface MenuData {
  restaurants: Restaurant[];
  products: Product[];
}

interface Ctx {
  event: EventInput;
  spec: MenuSpec;
  data: MenuData;
  rmap: Map<string, Restaurant>;
  diet: Record<DietGroup, number>;
  headcount: number;
  budget: number;
  /** Most restaurants allowed; lifted only to show picks that clash */
  maxRestaurants?: number;
  /** Inside an option evaluation: skip the upgrade pass */
  inner?: boolean;
}

function makeCtx(event: EventInput, spec: MenuSpec, data: MenuData): Ctx {
  const allVeg = spec.nonvegPref === "veg";
  const diet = {
    jain: event.diet.jain,
    veg: event.diet.veg + (allVeg ? event.diet.nonveg : 0),
    nonveg: allVeg ? 0 : event.diet.nonveg,
  };
  const headcount = event.diet.jain + event.diet.veg + event.diet.nonveg;
  return { event, spec, data, rmap: new Map(data.restaurants.map((r) => [r.id, r])), diet, headcount, budget: headcount * event.budgetPerHead };
}

const limit = (ctx: Ctx) => ctx.maxRestaurants ?? MAX_RESTAURANTS;
const hasPicks = (cs?: CourseSpec) => Boolean(cs?.picks && Object.keys(cs.picks).length);

/**
 * Guests one dish of a course feeds. Dishes of the same course share the
 * guests evenly, so two mains never mean two meals each.
 */
function guests(ctx: Ctx, cs: CourseSpec): Record<DietGroup, number> {
  const peers = ctx.spec.courses.filter((c) => c.course === cs.course && c.source === "restaurant");
  const out = { jain: 0, veg: 0, nonveg: 0 };
  for (const g of GROUPS) {
    if (peers.some((c) => c.skips?.includes(g))) continue;
    const feeding = peers.filter((c) => !c.feeds || c.feeds.includes(g));
    const list = feeding.length ? feeding : peers.slice(0, 1);
    const k = list.findIndex((c) => c.id === cs.id);
    if (k < 0) continue;
    out[g] = Math.floor(ctx.diet[g] / list.length) + (k < ctx.diet[g] % list.length ? 1 : 0);
  }
  return out;
}

/** A dish name matches a keyword when it has every word of it ("chocolate cake" ↔ "Chocolate Mousse Cake"). */
export function nameHas(name: string, kw: string | undefined): boolean {
  if (!kw) return false;
  const n = name.toLowerCase();
  return kw.toLowerCase().split(/\s+/).filter(Boolean).every((w) => n.includes(w.replace(/s$/, "")));
}

/* ---------- items ---------- */

export const itemRef = (r: Restaurant, i: MenuItem) => `${r.id}::${i.id}`;

function deref(ctx: Ctx, key?: string): { r: Restaurant; i: MenuItem } | null {
  if (!key) return null;
  const [rid, iid] = key.split("::");
  const r = ctx.rmap.get(rid);
  const i = r?.menu.find((x) => x.id === iid);
  return r && i ? { r, i } : null;
}

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

function avoided(ctx: Ctx, i: MenuItem) {
  if (!ctx.spec.avoid.length) return false;
  // "No onion" in a description is not onion.
  const text = `${i.name} ${i.description}`.replace(/\b(no|without|free of)\s+[a-z ,&]+/gi, "");
  return ctx.spec.avoid.some((w) => w.trim() && new RegExp(`\\b${escapeRe(w.trim())}`, "i").test(text));
}

function cuisineOk(cs: CourseSpec, i: MenuItem) {
  if (cs.cuisine !== "any") return i.cuisine === cs.cuisine;
  return !cs.allowed?.length || cs.allowed.includes(i.cuisine);
}

export const jainOk = (i: MenuItem) => i.isVeg && i.jain !== "no";

export function nonvegMatch(pref: MenuSpec["nonvegPref"], i: MenuItem) {
  if (i.isVeg) return false;
  if (pref === "chicken") return /chicken|murgh/i.test(i.name);
  if (pref === "egg") return /\begg/i.test(i.name);
  return true;
}

export const itemRating = (r: Restaurant, i: MenuItem) => i.rating ?? r.rating;

function rank(ctx: Ctx, r: Restaurant, items: MenuItem[], cs: CourseSpec) {
  const kw = cs.keyword?.toLowerCase().trim();
  const kwMiss = (i: MenuItem) => (kw && nameHas(i.name, kw) ? 0 : 1);
  const value = (a: MenuItem, b: MenuItem) => perServing(a) - perServing(b) || itemRating(r, b) - itemRating(r, a);
  const rated = (a: MenuItem, b: MenuItem) => itemRating(r, b) - itemRating(r, a) || perServing(a) - perServing(b);
  return [...items].sort((a, b) => kwMiss(a) - kwMiss(b) || (ctx.spec.priority === "value" ? value(a, b) : rated(a, b)));
}

function pool(ctx: Ctx, r: Restaurant, cs: CourseSpec) {
  return r.menu.filter((i) => i.course === cs.course && cuisineOk(cs, i) && !avoided(ctx, i));
}

/** Best dish at this restaurant for one diet group, or null. */
function bestFor(ctx: Ctx, r: Restaurant, cs: CourseSpec, group: DietGroup): MenuItem | null {
  const items = pool(ctx, r, cs);
  if (group === "jain") {
    const ranked = rank(ctx, r, items.filter(jainOk), cs);
    // The restaurant's own Jain tag beats our inference unless it costs a lot more.
    const tagged = ranked.find((i) => i.jain === "tagged");
    if (tagged && (ctx.spec.priority !== "value" || perServing(tagged) <= perServing(ranked[0]) * 1.25)) return tagged;
    return ranked[0] ?? null;
  }
  if (group === "veg") return rank(ctx, r, items.filter((i) => i.isVeg), cs)[0] ?? null;
  const preferred = items.filter((i) => nonvegMatch(ctx.spec.nonvegPref, i));
  return rank(ctx, r, preferred.length ? preferred : items.filter((i) => !i.isVeg), cs)[0] ?? null;
}

/* ---------- search ---------- */

interface Assign {
  primary: string;
  nonveg?: string;
}

function leadGroup(ctx: Ctx, cs: CourseSpec): DietGroup {
  const n = guests(ctx, cs);
  return n.veg > 0 ? "veg" : n.nonveg > 0 ? "nonveg" : "jain";
}

function candidates(ctx: Ctx, cs: CourseSpec): Assign[] {
  const locked = deref(ctx, cs.picks?.veg) ?? deref(ctx, cs.picks?.nonveg) ?? deref(ctx, cs.picks?.jain);
  let primaries: Restaurant[];
  if (locked) primaries = [locked.r];
  else {
    const lead = leadGroup(ctx, cs);
    const all = ctx.data.restaurants
      .map((r) => ({ r, i: bestFor(ctx, r, cs, lead) }))
      .filter((x): x is { r: Restaurant; i: MenuItem } => x.i !== null);
    const kw = cs.keyword?.toLowerCase().trim();
    const kwMiss = (x: { i: MenuItem }) => (kw && nameHas(x.i.name, kw) ? 0 : 1);
    // The primary restaurant also feeds the Jain guests: prefer ones that can.
    const jainOk = guests(ctx, cs).jain > 0 ? all.filter((x) => bestFor(ctx, x.r, cs, "jain") !== null) : all;
    const pool = jainOk.length ? jainOk : all;
    // A dish the organiser asked for by name is a must: only restaurants that have it.
    const scored = kw && pool.some((x) => !kwMiss(x)) ? pool.filter((x) => !kwMiss(x)) : pool;
    const byPriority = [...scored].sort(
      (a, b) =>
        kwMiss(a) - kwMiss(b) ||
        (ctx.spec.priority === "value"
          ? perServing(a.i) - perServing(b.i)
          : itemRating(b.r, b.i) - itemRating(a.r, a.i) || perServing(a.i) - perServing(b.i)),
    );
    const byPrice = [...scored].sort((a, b) => kwMiss(a) - kwMiss(b) || perServing(a.i) - perServing(b.i));
    // Restaurants that serve more of the requested courses let courses share a delivery.
    const covers = (r: Restaurant) => ctx.spec.courses.filter((c) => r.menu.some((i) => i.course === c.course)).length;
    const byCover = [...scored].sort((a, b) => kwMiss(a) - kwMiss(b) || covers(b.r) - covers(a.r) || itemRating(b.r, b.i) - itemRating(a.r, a.i));
    const favourites = ctx.spec.priority === "fewest" ? byCover : byPriority;
    // Mostly the priority's favourites, plus the cheapest so a fit is always considered,
    // plus the one serving the most courses so few deliveries are possible.
    primaries = [...new Set([...favourites.slice(0, MAX_PRIMARY - 2), byPrice[0], byCover[0], ...favourites.slice(MAX_PRIMARY - 2)].filter(Boolean).map((x) => x!.r))].slice(
      0,
      MAX_PRIMARY,
    );
  }
  const out: Assign[] = [];
  for (const p of primaries) {
    out.push({ primary: p.id });
    // Main course: non-veg guests may be better served by a second restaurant.
    if (cs.course === "main" && guests(ctx, cs).nonveg > 0 && !cs.picks?.nonveg) {
      const alt = ctx.data.restaurants
        .filter((r) => r.id !== p.id)
        .map((r) => ({ r, i: bestFor(ctx, r, cs, "nonveg") }))
        .filter((x): x is { r: Restaurant; i: MenuItem } => x.i !== null)
        .sort((a, b) => (ctx.spec.priority === "value" ? perServing(a.i) - perServing(b.i) : itemRating(b.r, b.i) - itemRating(a.r, a.i)))[0];
      if (alt) out.push({ primary: p.id, nonveg: alt.r.id });
    }
  }
  return out;
}

type Line = PlanLine & { rid: string; /** Diet groups this line feeds */ merged: DietGroup[] };

function plain(l: Line): PlanLine {
  const out: Partial<Line> = { ...l };
  delete out.rid;
  delete out.merged;
  return out as PlanLine;
}

function labelFor(groups: DietGroup[], ctx: Ctx, people: number): string | undefined {
  const present = GROUPS.filter((g) => ctx.diet[g] > 0);
  if (groups.length <= 1) return undefined;
  if (people === ctx.headcount && present.every((g) => groups.includes(g))) return "Everyone";
  return GROUPS.filter((g) => groups.includes(g)).map((g) => GROUP_LABEL[g]).join(" + ");
}

interface CourseOut {
  cs: CourseSpec;
  lines: Line[];
  drinks: SuppliesLine[];
  notes: string[];
}

interface Solution {
  courses: CourseOut[];
  total: number;
  quality: number;
  restaurants: number;
  /** Non-veg guests given a veg main */
  fallback: number;
  inferred: number;
  orders: ReturnType<typeof priceOrder>[];
  supplies: Plan["supplies"];
}

function mkLine(rid: string, i: MenuItem, group: DietGroup, people: number, cs: CourseSpec, merged: DietGroup[], label?: string): Line {
  const qty = cs.qty?.[group] ?? Math.max(1, Math.ceil((people * SHARE[cs.course]) / i.serves));
  return {
    rid,
    merged,
    itemId: i.id,
    name: i.name, imageUrl: i.imageUrl,
    group,
    groupLabel: label,
    course: cs.course,
    qty,
    unitPrice: i.price,
    total: qty * i.price,
    people,
    isVeg: i.isVeg,
    jain: i.jain,
    nong: i.nong,
    fallback: false,
  };
}

/** Best veg dish for a course anywhere, when the picked restaurant has none. */
function vegHelper(ctx: Ctx, cs: CourseSpec, used: Set<string>) {
  const all = ctx.data.restaurants
    .map((r) => ({ r, i: bestFor(ctx, r, { ...cs, cuisine: "any", allowed: undefined }, "veg") }))
    .filter((x): x is { r: Restaurant; i: MenuItem } => x.i !== null)
    .sort((a, b) => Number(used.has(b.r.id)) - Number(used.has(a.r.id)) || itemRating(b.r, b.i) - itemRating(a.r, a.i));
  return all[0] ?? null;
}

/** Best Jain dish for a course anywhere, preferring restaurants already delivering. */
function jainHelper(ctx: Ctx, cs: CourseSpec, used: Set<string>) {
  const find = (c: CourseSpec) =>
    ctx.data.restaurants
      .map((r) => ({ r, i: bestFor(ctx, r, c, "jain") }))
      .filter((x): x is { r: Restaurant; i: MenuItem } => x.i !== null);
  // Same cuisine if possible; otherwise any Jain dish for this course.
  let all = find(cs);
  if (!all.length) all = find({ ...cs, cuisine: "any", allowed: undefined });
  const kw = cs.keyword?.toLowerCase().trim();
  const kwHit = (x: { i: MenuItem }) => Number(nameHas(x.i.name, kw));
  // A Jain version of the requested dish first, then the restaurant's own Jain tag.
  const sorter = (a: { r: Restaurant; i: MenuItem }, b: { r: Restaurant; i: MenuItem }) =>
    kwHit(b) - kwHit(a) ||
    Number(b.i.jain === "tagged") - Number(a.i.jain === "tagged") ||
    (ctx.spec.priority === "value" ? perServing(a.i) - perServing(b.i) : itemRating(b.r, b.i) - itemRating(a.r, a.i));
  if (kw && all.some(kwHit)) return all.filter(kwHit).sort(sorter)[0];
  return all.filter((x) => used.has(x.r.id)).sort(sorter)[0] ?? all.sort(sorter)[0] ?? null;
}

function restaurantCourse(ctx: Ctx, cs: CourseSpec, a: Assign, used: Set<string>): CourseOut | null {
  const P = ctx.rmap.get(a.primary)!;
  const out: CourseOut = { cs, lines: [], drinks: [], notes: [] };
  const { jain, veg, nonveg } = guests(ctx, cs);
  const name = COURSE_LABEL[cs.course].toLowerCase();
  for (const g of cs.skips ?? []) if (ctx.diet[g] > 0) out.notes.push(`${GROUP_LABEL[g]} guests skip the ${name}, as you chose.`);

  let vegPick = deref(ctx, cs.picks?.veg);
  // Only non-veg or Jain dishes were picked here: find veg guests a dish elsewhere.
  if (!vegPick && veg > 0 && hasPicks(cs) && !bestFor(ctx, P, cs, "veg")) vegPick = vegHelper(ctx, cs, used);
  const vegItem = vegPick?.i ?? (veg > 0 || !SPLIT.includes(cs.course) ? bestFor(ctx, P, cs, "veg") : null);
  if (veg > 0 && !vegItem) return null;

  // Non-veg guests
  let nvItem: MenuItem | null = null;
  let nvRid = a.primary;
  if (nonveg > 0 && SPLIT.includes(cs.course)) {
    const pick = deref(ctx, cs.picks?.nonveg);
    if (pick) {
      nvItem = pick.i;
      nvRid = pick.r.id;
    } else {
      nvRid = a.nonveg ?? a.primary;
      nvItem = bestFor(ctx, ctx.rmap.get(nvRid)!, cs, "nonveg");
      if (!nvItem) nvRid = a.primary;
    }
  }

  // Jain guests
  let jItem: MenuItem | null = null;
  let jRid = a.primary;
  if (jain > 0) {
    const pick = deref(ctx, cs.picks?.jain);
    if (pick) {
      jItem = pick.i;
      jRid = pick.r.id;
    } else if (vegItem && jainOk(vegItem) && !SPLIT.includes(cs.course)) {
      jItem = vegItem;
    } else {
      jItem = bestFor(ctx, P, cs, "jain");
      if (!jItem) {
        const needed = ctx.spec.jainMode === "every" || cs.course === "main";
        const helper = needed ? jainHelper(ctx, cs, used) : null;
        if (helper) {
          jItem = helper.i;
          jRid = helper.r.id;
        } else {
          out.notes.push(
            needed
              ? `No Jain ${name} found nearby; Jain guests skip it.`
              : `Jain guests skip the ${name} (no Jain option at ${P.name}).`,
          );
        }
      }
    }
  }

  // Build lines, merging groups that share a dish.
  const vegRid = vegPick?.r.id ?? a.primary;
  const nvGetsVeg = nonveg > 0 && (!nvItem || (vegItem && nvItem.id === vegItem.id && nvRid === vegRid));
  const jainShares = jain > 0 && jItem && vegItem && jItem.id === vegItem.id && jRid === vegRid;
  if (vegItem && (veg > 0 || nvGetsVeg || jainShares)) {
    const groups: DietGroup[] = [...(veg > 0 ? ["veg" as const] : []), ...(nvGetsVeg ? ["nonveg" as const] : []), ...(jainShares ? ["jain" as const] : [])];
    const people = veg + (nvGetsVeg ? nonveg : 0) + (jainShares ? jain : 0);
    out.lines.push(mkLine(vegRid, vegItem, "veg", people, cs, groups, labelFor(groups, ctx, people)));
    if (nvGetsVeg && cs.course === "main") out.notes.push(`Non-veg guests get the veg ${name}.`);
  }
  if (nonveg > 0 && nvItem && !nvGetsVeg) out.lines.push(mkLine(nvRid, nvItem, "nonveg", nonveg, cs, ["nonveg"]));
  if (jain > 0 && jItem && !jainShares) out.lines.push(mkLine(jRid, jItem, "jain", jain, cs, ["jain"]));
  return out;
}

function instamartCourse(ctx: Ctx, cs: CourseSpec): CourseOut {
  const drinks = ctx.data.products.filter((p) => p.category === "drink");
  const out: CourseOut = { cs, lines: [], drinks: [], notes: [] };
  const servings = ctx.headcount;
  const pick = cs.picks?.veg ? drinks.find((p) => p.id === cs.picks!.veg) : null;
  const plan: { p: Product; servings: number }[] = [];
  if (pick) plan.push({ p: pick, servings });
  else {
    const kinds: DrinkKind[] = cs.drinkKinds?.length ? cs.drinkKinds : ["juice", "soft"];
    const chosen = kinds
      .map((k) => drinks.filter((p) => p.drinkKind === k).sort((a, b) => a.price / a.unitsPerPack - b.price / b.unitsPerPack)[0])
      .filter((p): p is Product => Boolean(p));
    if (!chosen.length) out.notes.push("No drinks found on Instamart.");
    for (const p of chosen) plan.push({ p, servings: Math.ceil(servings / chosen.length) });
  }
  for (const { p, servings: s } of plan) {
    const qty = cs.qty?.veg ?? Math.ceil(s / p.unitsPerPack);
    out.drinks.push({ productId: p.id, course: "drink", name: p.name, packLabel: p.packLabel, emoji: p.emoji, qty, unitPrice: p.price, total: qty * p.price, unitsPerPack: p.unitsPerPack });
  }
  out.drinks = instamartEdits(ctx, out.drinks, false);
  return out;
}

/** The organiser's Instamart changes: swapped products, set quantities, removed and added items. */
function instamartEdits(ctx: Ctx, planned: SuppliesLine[], withAdds: boolean): SuppliesLine[] {
  const ed = ctx.spec.instamart;
  if (!ed) return planned;
  const known = new Map([...ctx.data.products, ...(ed.products ?? [])].map((p) => [p.id, p]));
  const line = (p: Product, qty: number, extra: Partial<SuppliesLine> = {}): SuppliesLine => ({
    productId: p.id, name: p.name, packLabel: p.packLabel, emoji: p.emoji, qty, unitPrice: p.price, total: qty * p.price,
    unitsPerPack: p.perPerson > 0 ? p.unitsPerPack : undefined, ...extra,
  });
  const out: SuppliesLine[] = [];
  for (const l of planned) {
    const to = ed.replace?.[l.productId] ? known.get(ed.replace[l.productId]) : undefined;
    if (to && !planned.some((x) => x !== l && x.productId === to.id)) {
      // Same number of servings in the new pack size; things that aren't per person keep the count.
      const servings = l.unitsPerPack ? l.qty * l.unitsPerPack : 0;
      const qty = servings && to.perPerson > 0 ? Math.max(1, Math.ceil(servings / to.unitsPerPack)) : l.qty;
      out.push(line(to, qty, { course: l.course }));
    } else out.push(l);
  }
  for (const id of withAdds ? (ed.add ?? []) : []) {
    const p = known.get(id);
    if (p && !out.some((l) => l.productId === id)) {
      const qty = p.perPerson > 0 ? Math.max(1, Math.ceil((ctx.headcount * p.perPerson) / p.unitsPerPack)) : 1;
      out.push(line(p, qty, { added: true }));
    }
  }
  return out
    .map((l) => {
      const q = ed.qty?.[l.productId];
      return q === undefined ? l : { ...l, qty: q, total: q * l.unitPrice };
    })
    .filter((l) => l.qty > 0);
}

function assemble(ctx: Ctx, courses: CourseOut[]): Solution | null {
  const byR = new Map<string, Line[]>();
  for (const c of courses) for (const l of c.lines) byR.set(l.rid, [...(byR.get(l.rid) ?? []), l]);
  if (byR.size > limit(ctx)) return null;
  // Kitchens have a limit on meals per order.
  for (const [rid, ls] of byR) {
    const meals = ls.filter((l) => l.course === "main").reduce((s, l) => s + l.people, 0);
    const lockedMain = courses.some((c) => c.cs.course === "main" && c.cs.picks);
    if (meals > ctx.rmap.get(rid)!.maxMealsPerOrder && !lockedMain) return null;
  }
  const orders = [...byR.entries()].map(([rid, ls]) => priceOrder(ctx.rmap.get(rid)!, ls.map(plain)));
  const drinkLines = courses.flatMap((c) => c.drinks);
  const base = ctx.event.supplies ? sizeSupplies(ctx.headcount, ctx.data.products) : null;
  // Drinks were edited in their course; supplies and added items here.
  const imLines = [...drinkLines, ...instamartEdits(ctx, base?.lines ?? [], true)];
  const supplies = imLines.length
    ? {
        lines: imLines,
        itemTotal: imLines.reduce((s, l) => s + l.total, 0),
        handlingFee: INSTAMART_HANDLING_FEE,
        total: imLines.reduce((s, l) => s + l.total, 0) + INSTAMART_HANDLING_FEE,
      }
    : null;
  const total = orders.reduce((s, o) => s + o.total, 0) + (supplies?.total ?? 0);
  const lines = courses.flatMap((c) => c.lines);
  const weight = lines.reduce((s, l) => s + l.people * SHARE[l.course], 0) || 1;
  const quality =
    lines.reduce((s, l) => {
      const r = ctx.rmap.get(l.rid)!;
      const i = r.menu.find((x) => x.id === l.itemId)!;
      return s + itemRating(r, i) * l.people * SHARE[l.course];
    }, 0) / weight;
  return {
    courses,
    total,
    quality: Math.round(quality * 100) / 100,
    restaurants: byR.size,
    fallback: lines.filter((l) => l.course === "main" && l.group === "veg" && l.merged.includes("nonveg")).length,
    inferred: lines.filter((l) => l.group === "jain" && l.jain === "inferred").length,
    orders,
    supplies,
  };
}

function better(ctx: Ctx, a: Solution, b: Solution) {
  const fitA = a.total <= ctx.budget;
  const fitB = b.total <= ctx.budget;
  if (fitA !== fitB) return fitA;
  if (!fitA) return a.total < b.total; // neither fits: closest to budget
  if (a.fallback !== b.fallback) return a.fallback < b.fallback;
  const p = ctx.spec.priority;
  if (p === "value") return a.total < b.total || (a.total === b.total && a.quality > b.quality);
  if (p === "fewest") {
    if (a.restaurants !== b.restaurants) return a.restaurants < b.restaurants;
    if (a.quality !== b.quality) return a.quality > b.quality;
    return a.total < b.total;
  }
  if (a.inferred !== b.inferred) return a.inferred < b.inferred;
  if (a.quality !== b.quality) return a.quality > b.quality;
  return a.restaurants < b.restaurants || (a.restaurants === b.restaurants && a.total < b.total);
}

function search(ctx: Ctx): { best: Solution | null; empty: CourseSpec[] } {
  const specs = ctx.spec.courses;
  const restaurantSpecs = specs.filter((c) => c.source === "restaurant");
  const lists = restaurantSpecs.map((cs) => ({ cs, list: candidates(ctx, cs) }));
  const empty = lists.filter((x) => x.list.length === 0).map((x) => x.cs);
  const live = lists.filter((x) => x.list.length > 0);
  const instamart = specs.filter((c) => c.source === "instamart").map((cs) => instamartCourse(ctx, cs));
  const state: { best: Solution | null } = { best: null };

  const walk = (k: number, chosen: Assign[]) => {
    if (k === live.length) {
      const used = new Set(chosen.flatMap((a) => [a.primary, a.nonveg].filter(Boolean) as string[]));
      const outs: CourseOut[] = [];
      for (let n = 0; n < live.length; n++) {
        const o = restaurantCourse(ctx, live[n].cs, chosen[n], used);
        if (!o) return;
        outs.push(o);
      }
      const order = new Map(specs.map((c, idx) => [c.id, idx]));
      const all = [...outs, ...instamart].sort((x, y) => order.get(x.cs.id)! - order.get(y.cs.id)!);
      const sol = assemble(ctx, all);
      if (sol && (!state.best || better(ctx, sol, state.best))) state.best = sol;
      return;
    }
    for (const a of live[k].list) {
      const used = new Set([...chosen, a].flatMap((x) => [x.primary, x.nonveg].filter(Boolean) as string[]));
      if (used.size > limit(ctx)) continue;
      walk(k + 1, [...chosen, a]);
    }
  };
  walk(0, []);
  return { best: state.best, empty };
}

/* ---------- views ---------- */

function toPlan(ctx: Ctx, sol: Solution, empty: CourseSpec[]): Plan {
  const rname = (rid: string) => ctx.rmap.get(rid)!.name;
  const emptyNotes = new Map(
    empty.map((cs) => [
      cs.id,
      `No ${cs.cuisine === "any" ? "" : CUISINE_LABEL[cs.cuisine] + " "}${COURSE_LABEL[cs.course].toLowerCase()} found nearby. Try another cuisine.`,
    ]),
  );
  const out = new Map(sol.courses.map((c) => [c.cs.id, c]));
  // A dish whose guests are all gone (e.g. no more non-veg guests) isn't ordered or shown.
  const shown = ctx.spec.courses.filter((cs) => cs.source === "instamart" || Object.values(guests(ctx, cs)).some((n) => n > 0));
  const courses: CourseView[] = shown.map((cs) => {
    const c = out.get(cs.id);
    const lines = (c?.lines ?? []).map((l) => ({ ...plain(l), restaurantName: rname(l.rid) }));
    const drinks = c?.drinks ?? [];
    return {
      id: cs.id,
      course: cs.course,
      cuisine: cs.cuisine,
      source: cs.source,
      from: cs.source === "instamart" ? ["Instamart"] : [...new Set(lines.map((l) => l.restaurantName))],
      lines,
      drinks,
      cost: lines.reduce((s, l) => s + l.total, 0) + drinks.reduce((s, l) => s + l.total, 0),
      notes: c?.notes ?? (emptyNotes.has(cs.id) ? [emptyNotes.get(cs.id)!] : []),
      locked: hasPicks(cs),
    };
  });
  const orders = [...sol.orders].sort((a, b) => b.total - a.total);
  const notes: string[] = [];
  if (orders.length > 1) notes.push(`${orders.length} restaurants deliver separately${sol.supplies ? ", plus one Instamart order" : ""}.`);
  for (const o of orders) {
    const meals = o.lines.filter((l) => l.course === "main").reduce((s, l) => s + l.people, 0);
    const max = ctx.rmap.get(o.restaurantId)!.maxMealsPerOrder;
    if (meals > max) notes.push(`${o.restaurantName} usually takes up to ${max} meals an order; this one has ${meals}. Call ahead.`);
  }
  // Every dish Jain guests eat, including ones they share with veg guests.
  const confirm = [
    ...new Set(sol.courses.flatMap((c) => c.lines.filter((l) => l.merged.includes("jain") && l.jain === "inferred").map((l) => `${l.name} (${rname(l.rid)})`))),
  ];
  return {
    id: "menu",
    label: "Your menu",
    orders,
    supplies: sol.supplies,
    total: sol.total,
    budget: ctx.budget,
    perHead: Math.round(sol.total / Math.max(1, ctx.headcount)),
    notes,
    confirm,
    courses,
  };
}

/** The current solution with every choice locked, so one course can change at a time. */
function lockAll(spec: MenuSpec, sol: Solution): MenuSpec {
  const out = new Map(sol.courses.map((c) => [c.cs.id, c]));
  return {
    ...spec,
    courses: spec.courses.map((cs) => {
      const c = out.get(cs.id);
      if (!c || cs.source === "instamart") return cs;
      const picks: CourseSpec["picks"] = {};
      for (const l of c.lines) for (const g of l.merged) picks[g] = `${l.rid}::${l.itemId}`;
      return { ...cs, picks };
    }),
  };
}

/**
 * Best menu for the organiser's priority. If nothing fits, retry with the
 * cheapest dishes; if that fits, upgrade course by course while it still fits.
 */
function solveCtx(ctx: Ctx): { sol: Solution | null; empty: CourseSpec[] } {
  const first = search(ctx);
  if (!first.best || first.best.total <= ctx.budget || ctx.spec.priority === "value") return { sol: first.best, empty: first.empty };
  const second = search({ ...ctx, spec: { ...ctx.spec, priority: "value" } });
  const pick = second.best && second.best.total < first.best.total ? second.best : first.best;
  if (pick.total > ctx.budget || ctx.inner) return { sol: pick, empty: first.empty };
  return { sol: upgrade(ctx, pick), empty: first.empty };
}

function leadRating(ctx: Ctx, c: CourseOut) {
  const lead = leadGroup(ctx, c.cs);
  const l = c.lines.find((x) => x.group === lead) ?? c.lines[0];
  if (!l) return 0;
  const r = ctx.rmap.get(l.rid)!;
  const i = r.menu.find((x) => x.id === l.itemId);
  return i ? itemRating(r, i) : 0;
}

function upgrade(ctx: Ctx, start: Solution): Solution {
  let cur = start;
  for (let round = 0; round < 2; round++) {
    let improved = false;
    for (const c of cur.courses) {
      if (c.cs.source !== "restaurant") continue;
      const now = leadRating(ctx, c);
      const spec0 = ctx.spec.courses.find((x) => x.id === c.cs.id)!;
      if (hasPicks(spec0)) continue;
      const kw = spec0.keyword?.toLowerCase().trim();
      // Upgrades keep what the organiser asked for: cuisine and named dish.
      const keeps = (ref: string) => {
        const d = deref(ctx, ref);
        return Boolean(d && cuisineOk(spec0, d.i) && (!kw || nameHas(d.i.name, kw)));
      };
      const best = optionsFor(ctx, cur, c.cs.id, 60)
        .filter((o) => !o.current && keeps(o.id) && (o.rating ?? 0) > now && cur.total + o.delta <= ctx.budget)
        .sort((a, b) => (b.rating ?? 0) - (a.rating ?? 0) || a.delta - b.delta)[0];
      if (!best) continue;
      const locked = lockAll(ctx.spec, cur);
      const spec = { ...locked, courses: locked.courses.map((x) => (x.id === c.cs.id ? { ...x, cuisine: "any" as const, allowed: undefined, picks: best.picks, qty: undefined } : x)) };
      const next = search({ ...ctx, spec, inner: true }).best;
      if (!next || next.total > ctx.budget) continue;
      if (ctx.spec.priority === "fewest" && next.restaurants > cur.restaurants) continue;
      cur = next;
      improved = true;
    }
    if (!improved) break;
  }
  return cur;
}

/* ---------- public API ---------- */

const ORDER = new Map(COURSES.map((c, i) => [c, i]));

/**
 * Who eats which picked dish. Jain guests always get a Jain dish. A regular
 * dish picked next to its Jain version goes to the veg guests. Non-veg guests
 * get the non-veg dishes, or share the veg ones when none was picked.
 */
export function assignPicks(picks: DishPick[], diet: Record<DietGroup, number>, data: MenuData): Record<DietGroup, string[]> {
  const found = picks.flatMap((p) => {
    const [rid, iid] = p.ref.split("::");
    const item = data.restaurants.find((r) => r.id === rid)?.menu.find((i) => i.id === iid);
    return item ? [{ p, item }] : [];
  });
  const jainDishes = found.filter((x) => jainOk(x.item));
  const tagged = jainDishes.filter((x) => x.item.jain === "tagged");
  const veg = found.filter((x) => x.item.isVeg);
  const vegGets =
    diet.jain > 0
      ? veg.filter((x) => !jainOk(x.item) || !veg.some((y) => y.p.request === x.p.request && !jainOk(y.item)))
      : veg;
  const nonveg = found.filter((x) => !x.item.isVeg);
  const refs = (list: typeof found) => list.map((x) => x.p.ref);
  return { jain: refs(tagged.length ? tagged : jainDishes), veg: refs(vegGets), nonveg: refs(nonveg.length ? nonveg : vegGets) };
}

/** The menu item a dish word most likely means: closest name, in a wanted course if possible. */
export function findDish(word: string, data: MenuData, wanted: Course[] = []): MenuItem | null {
  const w = word.toLowerCase().trim();
  if (!w) return null;
  const hits = data.restaurants.flatMap((r) => r.menu).filter((i) => i.name.toLowerCase().includes(w));
  return (
    hits.sort(
      (a, b) =>
        Number(wanted.includes(b.course)) - Number(wanted.includes(a.course)) ||
        Number(b.name.toLowerCase().startsWith(w)) - Number(a.name.toLowerCase().startsWith(w)) ||
        a.name.length - b.name.length,
    )[0] ?? null
  );
}

export function specFromPrefs(prefs: MenuPrefs, data: MenuData, diet: Record<DietGroup, number>): MenuSpec {
  const courses: CourseSpec[] = [...new Set(prefs.courses)]
    .sort((a, b) => ORDER.get(a)! - ORDER.get(b)!)
    .map((course) => {
      const set = prefs.courseCuisine[course];
      const restaurantCourse = course !== "drink" || prefs.drinksFrom === "restaurant";
      const cuisineMatters = course === "soup" || course === "starter" || course === "main";
      const cs: CourseSpec = {
        id: course,
        course,
        cuisine: cuisineMatters ? (set ?? (prefs.cuisines.length === 1 ? prefs.cuisines[0] : "any")) : "any",
        source: restaurantCourse ? "restaurant" : "instamart",
      };
      if (cuisineMatters && cs.cuisine === "any" && prefs.cuisines.length > 1) cs.allowed = [...prefs.cuisines];
      if (course === "drink") cs.drinkKinds = prefs.drinkKinds;
      return cs;
    });
  // Dishes ticked in the chat are locked in; several in one course share the guests.
  const avoidRe = prefs.avoid.filter((w) => w.trim()).map((w) => new RegExp(`\\b${escapeRe(w.trim())}`, "i"));
  const wanted = (prefs.picks ?? []).filter((p) => !avoidRe.some((re) => re.test(p.name)));
  for (const course of [...new Set(wanted.map((p) => p.course))]) {
    const at = courses.findIndex((c) => c.course === course);
    if (at < 0 || (course === "drink" && prefs.drinksFrom === "instamart")) continue;
    const by = assignPicks(wanted.filter((p) => p.course === course), diet, data);
    const n = Math.max(by.jain.length, by.veg.length, by.nonveg.length);
    if (!n) continue;
    const skips = prefs.skips?.[course];
    const specs = Array.from({ length: n }, (_, k): CourseSpec => {
      const feeds = GROUPS.filter((g) => by[g][k]);
      return {
        id: k ? `${course}-${k + 1}` : course,
        course,
        cuisine: "any",
        source: "restaurant",
        picks: Object.fromEntries(feeds.map((g) => [g, by[g][k]])),
        chosen: true,
        feeds,
        ...(skips?.length ? { skips } : {}),
      };
    });
    courses.splice(at, 1, ...specs);
  }
  // Other dishes asked for by name become a preference on the course that serves them.
  for (const word of prefs.mustHave) {
    const w = word.toLowerCase().trim();
    if (!w) continue;
    const hit = findDish(w, data, prefs.courses);
    const course = prefs.dishAsks?.find((d) => d.word === w)?.course ?? hit?.course;
    if (!hit || !course || courses.some((c) => c.course === course && c.chosen)) continue;
    let cs = courses.find((c) => c.course === course && c.source === "restaurant" && !c.keyword);
    if (!cs) {
      const same = courses.filter((c) => c.course === course).length;
      cs = { id: same ? `${course}-${same + 1}` : course, course, cuisine: "any", source: "restaurant" };
      courses.push(cs);
      courses.sort((a, b) => ORDER.get(a.course)! - ORDER.get(b.course)!);
    }
    cs.keyword = w;
    cs.cuisine = "any";
    delete cs.allowed;
  }
  return {
    courses,
    priority: prefs.priority,
    jainMode: prefs.jainMode,
    nonvegPref: prefs.nonvegPref,
    avoid: prefs.avoid,
    note: prefs.note,
  };
}

function nextId(spec: MenuSpec, course: Course) {
  if (!spec.courses.some((c) => c.id === course)) return course;
  let n = 2;
  while (spec.courses.some((c) => c.id === `${course}-${n}`)) n++;
  return `${course}-${n}`;
}

/** Apply one edit to the spec. "cheaper" and "set_budget" are resolved by the caller. */
export function applyOp(spec: MenuSpec, op: MenuOp, data: MenuData): MenuSpec {
  const s: MenuSpec = structuredClone(spec);
  const cs = "courseId" in op && op.courseId ? s.courses.find((c) => c.id === op.courseId) : undefined;
  switch (op.op) {
    case "pick": {
      if (!cs) break;
      cs.picks = { ...op.picks };
      cs.chosen = true;
      delete cs.qty;
      const lead = op.picks.veg ?? op.picks.nonveg ?? op.picks.jain;
      if (cs.source === "restaurant" && lead) {
        const [rid, iid] = lead.split("::");
        const item = data.restaurants.find((r) => r.id === rid)?.menu.find((i) => i.id === iid);
        if (item && (cs.course === "soup" || cs.course === "starter" || cs.course === "main")) {
          cs.cuisine = item.cuisine;
          delete cs.allowed;
        }
      }
      break;
    }
    case "add_course": {
      const source = op.source ?? (op.course === "drink" ? "instamart" : "restaurant");
      s.courses.push({
        id: nextId(s, op.course),
        course: op.course,
        cuisine: op.cuisine ?? "any",
        source,
        keyword: op.keyword || undefined,
      });
      s.courses.sort((a, b) => ORDER.get(a.course)! - ORDER.get(b.course)!);
      break;
    }
    case "remove_course":
      s.courses = s.courses.filter((c) => c.id !== op.courseId);
      break;
    case "set_cuisine":
      if (cs) {
        cs.cuisine = op.cuisine;
        delete cs.allowed;
        delete cs.picks;
        delete cs.chosen;
        delete cs.keyword;
      }
      break;
    case "set_keyword":
      if (cs) {
        cs.keyword = op.keyword;
        cs.cuisine = "any";
        delete cs.allowed;
        delete cs.picks;
        delete cs.chosen;
      }
      break;
    case "set_qty":
      if (cs) cs.qty = { ...cs.qty, [op.group]: Math.max(0, Math.round(op.qty)) };
      break;
    case "set_source":
      if (cs) {
        cs.source = op.source;
        delete cs.picks;
        delete cs.chosen;
        delete cs.feeds;
        delete cs.qty;
      }
      break;
    case "set_priority":
      s.priority = op.priority;
      break;
    case "set_jain_mode":
      s.jainMode = op.mode;
      break;
    case "set_nonveg":
      s.nonvegPref = op.pref;
      for (const c of s.courses) if (c.picks?.nonveg) delete c.picks.nonveg;
      break;
    case "avoid": {
      const w = op.keyword.trim().toLowerCase();
      if (w && !s.avoid.includes(w)) s.avoid.push(w);
      // Drop locked picks that now clash.
      for (const c of s.courses) {
        for (const g of GROUPS) {
          const ref = c.picks?.[g];
          if (!ref) continue;
          const [rid, iid] = ref.split("::");
          const item = data.restaurants.find((r) => r.id === rid)?.menu.find((i) => i.id === iid);
          if (item && new RegExp(`\\b${escapeRe(w)}`, "i").test(item.name)) delete c.picks![g];
        }
      }
      break;
    }
    case "unlock":
      if (cs) {
        delete cs.picks;
        delete cs.chosen;
        delete cs.qty;
      }
      break;
    case "im_qty": {
      const ed = (s.instamart ??= {});
      ed.qty = { ...ed.qty, [op.productId]: Math.max(0, Math.min(500, Math.round(op.qty))) };
      break;
    }
    case "im_replace": {
      const ed = (s.instamart ??= {});
      ed.products = [...(ed.products ?? []).filter((p) => p.id !== op.product.id), op.product];
      // An item the organiser added: swap it in the added list.
      if (ed.add?.includes(op.productId)) ed.add = ed.add.map((id) => (id === op.productId ? op.product.id : id));
      else {
        // Point anything already swapped to this product at the new one.
        const origin = Object.entries(ed.replace ?? {}).find(([, to]) => to === op.productId)?.[0] ?? op.productId;
        ed.replace = { ...ed.replace, [origin]: op.product.id };
      }
      if (ed.qty) {
        delete ed.qty[op.productId];
        delete ed.qty[op.product.id];
      }
      break;
    }
    case "im_add": {
      const ed = (s.instamart ??= {});
      ed.products = [...(ed.products ?? []).filter((p) => p.id !== op.product.id), op.product];
      if (!ed.add?.includes(op.product.id)) ed.add = [...(ed.add ?? []), op.product.id];
      if (op.qty !== undefined) ed.qty = { ...ed.qty, [op.product.id]: Math.max(1, Math.round(op.qty)) };
      else if (ed.qty?.[op.product.id] === 0) delete ed.qty[op.product.id];
      break;
    }
  }
  return s;
}

export function solveMenu(event: EventInput, spec: MenuSpec, data: MenuData): MenuResult {
  const ctx = makeCtx(event, spec, data);
  const { sol, empty } = solveCtx(ctx);
  if (!sol && spec.courses.some(hasPicks)) {
    // The picks need too many restaurants. Keep them all and let the organiser decide.
    const wide = { ...ctx, maxRestaurants: Infinity };
    const all = solveCtx(wide);
    if (all.sol && all.sol.restaurants > MAX_RESTAURANTS) return { ...finish(wide, all.sol, all.empty, false), conflict: conflict(ctx, all.sol) };
  }
  if (!sol) {
    // Nothing works with the locked dishes: drop the locks and try again.
    const unlocked = {
      ...spec,
      courses: spec.courses.map((c) => {
        const x = { ...c };
        delete x.picks;
        delete x.chosen;
        delete x.qty;
        return x;
      }),
    };
    const retry = solveCtx(makeCtx(event, unlocked, data));
    if (!retry.sol) throw new Error("No menu could be built from these restaurants.");
    return finish(makeCtx(event, unlocked, data), retry.sol, retry.empty);
  }
  return finish(ctx, sol, empty);
}

/** Why the picks can't be ordered together, with single changes that fix it. */
function conflict(strict: Ctx, sol: Solution): NonNullable<MenuResult["conflict"]> {
  const fixes: Suggestion[] = [];
  for (const c of sol.courses) {
    if (c.cs.source !== "restaurant" || !c.lines.length) continue;
    // Only options that bring the menu back within the limit get a price here.
    const opts = optionsFor(strict, sol, c.cs.id, 60).filter((o) => !o.current);
    const fits = opts.filter((o) => sol.total + o.delta <= strict.budget);
    const best = [...(fits.length ? fits : opts)].sort((a, b) => (b.rating ?? 0) - (a.rating ?? 0) || a.delta - b.delta)[0];
    if (best)
      fixes.push({
        label: `${COURSE_LABEL[c.cs.course]}: ${best.label} (${best.restaurantName}) instead of ${c.lines[0].name}`,
        saves: -best.delta,
        ops: [{ op: "pick", courseId: c.cs.id, picks: best.picks }],
      });
  }
  fixes.sort((a, b) => b.saves - a.saves);
  const locked = strict.spec.courses.filter(hasPicks);
  return {
    text: `Your dishes need ${sol.restaurants} restaurants, and one event can have at most ${MAX_RESTAURANTS}. Nothing has been replaced. Which one should change?`,
    fixes: [
      ...fixes.slice(0, 3),
      { label: "Let Swiggy choose all the dishes again", saves: 0, ops: locked.map((c) => ({ op: "unlock" as const, courseId: c.id })) },
    ],
  };
}

/** Total for a menu with the cheapest dishes in every open course, or null if it can't be ordered. */
export function menuTotal(event: EventInput, spec: MenuSpec, data: MenuData): number | null {
  const ctx = makeCtx(event, { ...spec, priority: "value" }, data);
  return search({ ...ctx, inner: true }).best?.total ?? null;
}

function finish(ctx: Ctx, sol: Solution, empty: CourseSpec[], suggest = true): MenuResult {
  const plan = toPlan(ctx, sol, empty);
  const over = Math.max(0, sol.total - ctx.budget);
  return { plan, over, suggestions: suggest && over > 0 ? suggestions(ctx, sol, over) : [], spec: ctx.spec };
}

/* ---------- alternatives and savings ---------- */

function totalWith(ctx: Ctx, spec: MenuSpec): number | null {
  const { sol } = solveCtx({ ...ctx, spec, inner: true });
  return sol ? sol.total : null;
}

function optionsFor(ctx: Ctx, sol: Solution, courseId: string, limit = 12, cuisine?: Cuisine): CourseOption[] {
  const locked = lockAll(ctx.spec, sol);
  const cs = locked.courses.find((c) => c.id === courseId);
  if (!cs) return [];
  const current = sol.courses.find((c) => c.cs.id === courseId);
  const base = sol.total;
  const opts: CourseOption[] = [];

  if (cs.source === "instamart") {
    const drinks = ctx.data.products.filter((p) => p.category === "drink");
    const currentIds = new Set(current?.drinks.map((d) => d.productId));
    for (const p of drinks) {
      const spec = { ...locked, courses: locked.courses.map((c) => (c.id === courseId ? { ...c, picks: { veg: p.id }, qty: undefined } : c)) };
      const t = totalWith(ctx, spec);
      if (t === null) continue;
      opts.push({
        id: p.id,
        label: p.name,
        restaurantName: "Instamart",
        detail: `${p.packLabel} · serves ${p.unitsPerPack}`,
        perHead: Math.round(p.price / p.unitsPerPack),
        delta: t - base,
        current: currentIds.size === 1 && currentIds.has(p.id),
        picks: { veg: p.id },
      });
    }
  } else {
    const lead = leadGroup(ctx, cs);
    const own = ctx.spec.courses.find((c) => c.id === courseId);
    const mine = own?.chosen ? own.picks : undefined;
    const people = guests(ctx, cs);
    const currentLine = current?.lines.find((l) => l.merged.includes(lead));
    for (const r of ctx.data.restaurants) {
      const free = { ...cs, cuisine: "any" as const, allowed: undefined, keyword: undefined, picks: undefined };
      // Browsing one cuisine shows more of each restaurant's dishes.
      const items = rank(
        ctx,
        r,
        pool(ctx, r, free).filter((i) => (!cuisine || i.cuisine === cuisine) && (lead === "jain" ? jainOk(i) : lead === "veg" ? i.isVeg : !i.isVeg)),
        free,
      ).slice(0, cuisine ? 8 : 3);
      for (const i of items) {
        const isCurrent = Boolean(currentLine && currentLine.itemId === i.id && currentLine.rid === r.id);
        if (isCurrent) {
          opts.push({
            id: itemRef(r, i),
            label: i.name,
            restaurantName: r.name, imageUrl: i.imageUrl,
            detail: [CUISINE_LABEL[i.cuisine], people.jain > 0 && jainOk(i) ? "Jain-friendly" : ""].filter(Boolean).join(" · "),
            cuisine: i.cuisine,
            perHead: Math.round(perServing(i) * SHARE[cs.course]),
            delta: 0,
            rating: itemRating(r, i),
            current: true,
            picks: cs.picks ?? {},
          });
          continue;
        }
        const picks: CourseSpec["picks"] = { [lead]: itemRef(r, i) };
        // Changing one dish keeps what the organiser picked for the other guests.
        if (mine?.jain && lead !== "jain") picks.jain = mine.jain === mine[lead] && jainOk(i) ? itemRef(r, i) : mine.jain;
        if (mine?.nonveg && lead === "veg") picks.nonveg = mine.nonveg === mine.veg ? itemRef(r, i) : mine.nonveg;
        const nv = !picks.nonveg && lead === "veg" && people.nonveg > 0 && SPLIT.includes(cs.course) ? bestFor(ctx, r, { ...free, cuisine: i.cuisine }, "nonveg") : null;
        if (nv) picks.nonveg = itemRef(r, nv);
        const spec = {
          ...locked,
          courses: locked.courses.map((c) => (c.id === courseId ? { ...c, cuisine: i.cuisine, allowed: undefined, keyword: undefined, picks, qty: undefined } : c)),
        };
        const t = totalWith(ctx, spec);
        if (t === null) continue;
        opts.push({
          id: itemRef(r, i),
          label: i.name,
          restaurantName: r.name, imageUrl: i.imageUrl,
          detail: [CUISINE_LABEL[i.cuisine], nv ? `non-veg: ${nv.name}` : "", people.jain > 0 && jainOk(i) ? "Jain-friendly" : ""].filter(Boolean).join(" · "),
          cuisine: i.cuisine,
          perHead: Math.round(perServing(i) * SHARE[cs.course]),
          delta: t - base,
          rating: itemRating(r, i),
          current: false,
          picks,
        });
      }
    }
  }
  return opts.sort((a, b) => Number(b.current) - Number(a.current) || a.delta - b.delta).slice(0, limit);
}

/** Fix one course to the dishes it has now (before changing its quantities). */
export function lockCourse(event: EventInput, spec: MenuSpec, data: MenuData, courseId: string): MenuSpec {
  const cs = spec.courses.find((c) => c.id === courseId);
  if (!cs || cs.source === "instamart" || (cs.picks && Object.keys(cs.picks).length)) return spec;
  const ctx = makeCtx(event, spec, data);
  const { sol } = solveCtx(ctx);
  if (!sol) return spec;
  const locked = lockAll(spec, sol).courses.find((c) => c.id === courseId)!;
  return { ...spec, courses: spec.courses.map((c) => (c.id === courseId ? { ...c, picks: locked.picks } : c)) };
}

/**
 * Apply one edit the way the organiser sees it priced: changing a dish keeps
 * every other course as it is, so the ₹ change shown is the change they get.
 */
export function applyEdit(event: EventInput, spec: MenuSpec, op: MenuOp, data: MenuData): MenuSpec {
  let sp = spec;
  if (op.op === "pick") for (const c of sp.courses) if (c.id !== op.courseId) sp = lockCourse(event, sp, data, c.id);
  return applyOp(sp, op, data);
}

export function courseOptions(event: EventInput, spec: MenuSpec, data: MenuData, courseId: string, cuisine?: Cuisine): CourseOption[] {
  const ctx = makeCtx(event, spec, data);
  const { sol } = solveCtx(ctx);
  if (sol) return optionsFor(ctx, sol, courseId, cuisine ? 40 : 24, cuisine);
  // Picks that clash: still offer every dish, so the organiser can sort it out.
  const wide = { ...ctx, maxRestaurants: Infinity };
  const all = solveCtx(wide).sol;
  return all ? optionsFor(wide, all, courseId, cuisine ? 40 : 24, cuisine) : [];
}

type Move = Suggestion & { keeps: boolean };

/**
 * Money-saving changes for each course: the cheaper dish in the same
 * cuisine, the cheapest dish in any cuisine, and dropping optional courses.
 */
function savings(ctx: Ctx, sol: Solution, every = false, keepChosen = false): Move[] {
  const out: Move[] = [];
  for (const c of sol.courses) {
    const spec0 = ctx.spec.courses.find((x) => x.id === c.cs.id) ?? c.cs;
    // Instamart drinks the organiser changed by hand count as their own pick too.
    const imEdited = spec0.source === "instamart" && spec0.course === "drink" && Boolean(Object.keys(ctx.spec.instamart?.replace ?? {}).length || Object.keys(ctx.spec.instamart?.qty ?? {}).length);
    if (keepChosen && (spec0.chosen || imEdited)) continue;
    const instead = spec0.chosen && c.lines.length ? ` instead of ${c.lines[0].name}` : "";
    const cheaper = optionsFor(ctx, sol, c.cs.id, 60).filter((o) => !o.current && o.delta < 0);
    const sameCuisine = (o: CourseOption) => {
      const d = deref(ctx, o.id);
      return !d || cuisineOk(spec0, d.i);
    };
    const same = cheaper.filter(sameCuisine).sort((a, b) => a.delta - b.delta)[0];
    const any = [...cheaper].sort((a, b) => a.delta - b.delta)[0];
    // Every cheaper dish when searching for the smallest fix; else the two biggest savers.
    for (const best of every ? cheaper : [same, any !== same ? any : undefined]) {
      if (!best) continue;
      out.push({
        label: `${COURSE_LABEL[c.cs.course]}: ${best.label}${best.restaurantName !== "Instamart" ? ` (${best.restaurantName})` : ""}${instead}`,
        saves: -best.delta,
        ops: [{ op: "pick", courseId: c.cs.id, picks: best.picks }],
        keeps: sameCuisine(best),
      });
    }
    if (c.cs.course !== "main") {
      const without = { ...ctx.spec, courses: ctx.spec.courses.filter((x) => x.id !== c.cs.id) };
      const t = totalWith(ctx, without);
      if (t !== null && t < sol.total)
        out.push({ label: `Skip the ${COURSE_LABEL[c.cs.course].toLowerCase()}`, saves: sol.total - t, ops: [{ op: "remove_course", courseId: c.cs.id }], keeps: false });
    }
    if (c.cs.course === "drink" && c.cs.source === "restaurant") {
      const spec = { ...ctx.spec, courses: ctx.spec.courses.map((x) => (x.id === c.cs.id ? { ...x, source: "instamart" as const, picks: undefined } : x)) };
      const t = totalWith(ctx, spec);
      if (t !== null && t < sol.total)
        out.push({ label: "Drinks from Instamart instead", saves: sol.total - t, ops: [{ op: "set_source", courseId: c.cs.id, source: "instamart" }], keeps: true });
    }
  }
  return out.sort((a, b) => b.saves - a.saves);
}

/**
 * Greedy changes until `amount` is saved: dish swaps first; skipping an
 * optional course only when allowed and swaps aren't enough.
 */
function cheaperOps(
  ctx: Ctx,
  amount: number,
  courseId?: string,
  allowSkip = false,
  keepChosen = false,
): { ops: MenuOp[]; saved: number; labels: string[] } {
  let spec = ctx.spec;
  let steps: { ops: MenuOp[]; label: string }[] = [];
  let saved = 0;
  // Phases: same-cuisine swaps, then any swap, then (if allowed) skipping a course.
  const phases: { kinds: string[]; keepsOnly: boolean }[] = [
    { kinds: ["pick", "set_source"], keepsOnly: true },
    { kinds: ["pick", "set_source"], keepsOnly: false },
    ...(allowSkip ? [{ kinds: ["pick", "set_source", "remove_course"], keepsOnly: false }] : []),
  ];
  const start = solveCtx(ctx).sol?.total;
  if (start === undefined) return { ops: [], saved: 0, labels: [] };
  for (const { kinds, keepsOnly } of phases) {
    for (let step = 0; step < 8 && saved < amount; step++) {
      const c2 = { ...ctx, spec };
      const { sol } = solveCtx(c2);
      if (!sol) break;
      saved = start - sol.total;
      if (saved >= amount) break;
      const moves = savings(c2, sol, true, keepChosen).filter(
        (s) => kinds.includes(s.ops[0].op) && (!keepsOnly || s.keeps) && (!courseId || ("courseId" in s.ops[0] && s.ops[0].courseId === courseId)),
      );
      if (!moves.length) break;
      // Smallest change that covers what's left, else the biggest.
      const need = amount - saved;
      const pick = [...moves].filter((s) => s.saves >= need).sort((a, b) => a.saves - b.saves)[0] ?? [...moves].sort((a, b) => b.saves - a.saves)[0];
      const first = pick.ops[0];
      // Skipping a course makes earlier changes to it pointless.
      if (first.op === "remove_course") steps = steps.filter((st) => !st.ops.some((o) => "courseId" in o && o.courseId === first.courseId));
      steps.push({ ops: pick.ops, label: pick.label });
      spec = pick.ops.reduce((sp, op) => applyEdit(ctx.event, sp, op, ctx.data), spec);
      const after = solveCtx({ ...ctx, spec }).sol;
      if (after) saved = start - after.total;
      if (courseId) break;
    }
  }
  return { ops: steps.flatMap((st) => st.ops), saved, labels: steps.map((st) => st.label) };
}

export function resolveCheaper(event: EventInput, spec: MenuSpec, data: MenuData, amount?: number, courseId?: string, keepChosen = false) {
  const ctx = makeCtx(event, spec, data);
  const { sol } = solveCtx(ctx);
  const target = amount ?? (sol ? Math.max(1, sol.total - ctx.budget) : 1);
  return cheaperOps(ctx, target, courseId, false, keepChosen);
}

function suggestions(ctx: Ctx, sol: Solution, over: number): Suggestion[] {
  const singles = savings(ctx, sol);
  const fit = cheaperOps(ctx, over, undefined, true);
  const list: Suggestion[] = [];
  if (fit.ops.length > 1 && fit.saved >= over)
    list.push({ label: `Make it fit · ${fit.ops.length} changes`, saves: fit.saved, ops: fit.ops, details: fit.labels });
  // Single changes: ones that fit on their own first (keeping the cuisine first), then the biggest savers.
  const fits = singles.filter((s) => s.saves >= over).sort((a, b) => Number(b.keeps) - Number(a.keeps) || a.saves - b.saves);
  const rest = singles.filter((s) => s.saves < over).sort((a, b) => Number(b.keeps) - Number(a.keeps) || b.saves - a.saves);
  for (const s of [...fits, ...rest])
    if (list.length < 3 && !list.some((x) => x.label === s.label)) list.push({ label: s.label, saves: s.saves, ops: s.ops });
  return list;
}

export { GROUP_LABEL };
