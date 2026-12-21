import "server-only";
import { applyReview, reviewMenus, type MenuReview } from "../gemini";
import { loadSwiggyData, type DataSource } from "../swiggy";
import { COURSES, type Course, type Cuisine, type DrinkKind, type EventInput, type MenuOp, type MenuResult, type MenuSpec, type Plan } from "../types";
import { COURSE_LABEL } from "./classify";
import type { Catalog } from "./intake";
import { applyEdit, applyOp, lockCourse, resolveCheaper, solveMenu, type MenuData } from "./solver";

export interface Loaded {
  data: MenuData;
  review: MenuReview;
  source: DataSource;
  error?: string;
}

/** Restaurants and Instamart near the venue, after the AI menu review. */
export async function loadMenuData(note: string, avoid: string[] = [], jainGuests = true): Promise<Loaded> {
  const raw = await loadSwiggyData();
  const fullNote = [note, avoid.length ? `Avoid: ${avoid.join(", ")}` : ""].filter(Boolean).join(". ");
  const review = await reviewMenus(raw.restaurants, fullNote, jainGuests);
  return {
    data: { restaurants: applyReview(raw.restaurants, review), products: raw.supplies },
    review,
    source: raw.source,
    error: raw.error,
  };
}

/** What's on offer near the venue, for the intake questions (no AI review needed). */
export async function loadCatalog() {
  const raw = await loadSwiggyData();
  const data: MenuData = { restaurants: raw.restaurants, products: raw.supplies };
  return { catalog: catalog(data), data, dataSource: raw.source, restaurantsSearched: raw.restaurants.length };
}

export function catalog(data: MenuData): Catalog {
  const cuisinesByCourse = Object.fromEntries(COURSES.map((c) => [c, [] as Cuisine[]])) as Record<Course, Cuisine[]>;
  for (const r of data.restaurants)
    for (const i of r.menu) if (!cuisinesByCourse[i.course].includes(i.cuisine)) cuisinesByCourse[i.course].push(i.cuisine);
  const drinkKinds = [...new Set(data.products.filter((p) => p.category === "drink").map((p) => p.drinkKind).filter(Boolean))] as DrinkKind[];
  return { cuisinesByCourse, drinkKinds, restaurants: data.restaurants.length };
}

/** Apply edits in order; "cheaper" and "set_budget" are worked out here. */
export function runOps(event: EventInput, spec: MenuSpec, ops: MenuOp[], data: MenuData) {
  let ev = event;
  let sp = spec;
  for (const op of ops) {
    if (op.op === "set_budget") {
      ev = { ...ev, budgetPerHead: Math.max(10, Math.round(op.perHead)) };
    } else if (op.op === "cheaper") {
      // Only dishes Swiggy chose change here; the organiser's own picks need their OK.
      const mine = new Set(sp.courses.filter((c) => c.chosen).map((c) => c.id));
      const { ops: cuts } = resolveCheaper(ev, sp, data, op.amount, op.courseId, true);
      sp = cuts.reduce((s, o) => applyEdit(ev, s, o, data), sp);
      sp = { ...sp, courses: sp.courses.map((c) => ({ ...c, chosen: mine.has(c.id) || undefined })) };
    } else if (op.op === "im_qty" || op.op === "im_replace" || op.op === "im_add") {
      // An Instamart change shouldn't quietly change the food: keep every dish as it is.
      for (const c of sp.courses) sp = lockCourse(ev, sp, data, c.id);
      sp = applyOp(sp, op, data);
    } else if (op.op === "pick") {
      sp = applyEdit(ev, sp, op, data);
    } else if (op.op === "set_qty") {
      // Keep the dish the organiser is looking at; only its quantity changes.
      sp = applyOp(lockCourse(ev, sp, data, op.courseId), op, data);
    } else {
      sp = applyOp(sp, op, data);
    }
  }
  return { event: ev, spec: sp };
}

export function solve(event: EventInput, spec: MenuSpec, data: MenuData): MenuResult {
  return solveMenu(event, spec, data);
}

/** Plain-language list of what changed between two menus. */
export function diff(before: Plan, after: Plan): string[] {
  const out: string[] = [];
  const a = new Map((before.courses ?? []).map((c) => [c.id, c]));
  const b = new Map((after.courses ?? []).map((c) => [c.id, c]));
  const dishes = (c: NonNullable<Plan["courses"]>[number]) =>
    [...c.lines.map((l) => `${l.name} (${l.restaurantName})`), ...c.drinks.map((d) => d.name)].join(", ");
  for (const [id, c] of b) {
    const prev = a.get(id);
    const name = COURSE_LABEL[c.course];
    if (!prev) out.push(`Added ${name.toLowerCase()}: ${dishes(c) || "nothing found"}`);
    else if (dishes(prev) !== dishes(c)) out.push(`${name}: ${dishes(c)}`);
    else {
      const qa = prev.lines.map((l) => l.qty).join() + prev.drinks.map((d) => d.qty).join();
      const qb = c.lines.map((l) => l.qty).join() + c.drinks.map((d) => d.qty).join();
      if (qa !== qb) out.push(`${name}: quantities updated`);
    }
  }
  for (const [id, c] of a) if (!b.has(id)) out.push(`Removed the ${COURSE_LABEL[c.course].toLowerCase()}`);
  // Instamart supplies and extras (drinks are covered by their course above)
  const im = (p: Plan) => new Map((p.supplies?.lines ?? []).filter((l) => l.course !== "drink").map((l) => [l.productId, l]));
  const ia = im(before);
  const ib = im(after);
  for (const [id, l] of ib) {
    const prev = ia.get(id);
    if (!prev) out.push(`Instamart: added ${l.name} × ${l.qty}`);
    else if (prev.qty !== l.qty) out.push(`Instamart: ${l.name} × ${l.qty}`);
  }
  for (const [id, l] of ia) if (!ib.has(id)) out.push(`Instamart: removed ${l.name}`);
  return out;
}

export function sourceInfo(l: Loaded) {
  return { dataSource: l.source, dataError: l.error, restaurantsSearched: l.data.restaurants.length };
}
