import { GROUP_LABEL, perServing } from "../planner";
import type { Course, DietGroup, DishOption, DishPick, EventInput, GuestGap, MenuItem, MenuPrefs, Restaurant } from "../types";
import { COURSE_LABEL, CUISINE_LABEL } from "./classify";
import { assignPicks, itemRating, itemRef, jainOk, menuTotal, nonvegMatch, SHARE, specFromPrefs, type MenuData } from "./solver";

/**
 * The dishes shown in the chat: real options for what the organiser asked,
 * kept to those that fit the per-head budget together with the rest of the
 * menu (other courses at their cheapest, delivery, GST and supplies).
 */

export interface Shortlist {
  groups: { request: string; label: string; note?: string; options: DishOption[] }[];
  /** Refs ticked when the list opens */
  ticked: string[];
  /** Set when even the cheapest menu with these courses is over budget: what that costs per head */
  minPerHead?: number;
}

/** Courses the chat offers dishes for (drinks have their own questions) */
export const LIST_COURSES: Course[] = ["soup", "starter", "main", "dessert"];
const PER_GROUP = 12;

const pickOf = (o: DishPick): DishPick => ({ course: o.course, ref: o.ref, name: o.name, request: o.request });

function total(event: EventInput, prefs: MenuPrefs, course: Course, picks: DishPick[], data: MenuData) {
  const others = (prefs.picks ?? []).filter((p) => p.course !== course);
  const courses = prefs.courses.includes(course) ? prefs.courses : [...prefs.courses, course];
  return menuTotal(event, specFromPrefs({ ...prefs, courses, picks: [...others, ...picks] }, data, event.diet), data);
}

/** Guests by the dish they can be given ("all veg" moves non-veg guests over) */
function dietOf(event: EventInput, prefs: MenuPrefs): Record<DietGroup, number> {
  const { jain, veg, nonveg } = event.diet;
  return prefs.nonvegPref === "veg" ? { jain, veg: veg + nonveg, nonveg: 0 } : { jain, veg, nonveg };
}

const jainNeeded = (prefs: MenuPrefs, course: Course) => prefs.jainMode === "every" || course === "main";

function allowed(prefs: MenuPrefs, i: MenuItem) {
  const text = `${i.name} ${i.description}`.toLowerCase().replace(/\b(no|without|free of)\s+[a-z ,&]+/g, "");
  return !prefs.avoid.some((w) => w.trim() && text.includes(w.toLowerCase().trim()));
}

/**
 * The limit dishes are held to. When the chosen courses can't fit the budget
 * at all, it's the cheapest they can cost, so the list still guides well.
 */
function limits(event: EventInput, prefs: MenuPrefs, course: Course, data: MenuData) {
  const budget = event.headcount * event.budgetPerHead;
  // The cheapest menu with any dish here, not just the ones they named.
  const named = new Set((prefs.dishAsks ?? []).filter((d) => d.course === course).map((d) => d.word));
  const open = { ...prefs, mustHave: prefs.mustHave.filter((w) => !named.has(w)) };
  const floor = total(event, open, course, [], data) ?? 0;
  return { floor, max: Math.max(budget, floor), short: floor > budget };
}

export function shortlist(event: EventInput, prefs: MenuPrefs, course: Course, data: MenuData): Shortlist {
  const { floor, max, short } = limits(event, prefs, course, data);
  const diet = dietOf(event, prefs);
  const all = data.restaurants.flatMap((r) => r.menu.filter((i) => i.course === course && allowed(prefs, i)).map((i) => ({ r, i })));
  const usable = all.filter(({ i }) => i.isVeg || (diet.nonveg > 0 && (prefs.nonvegPref === "any" || nonvegMatch(prefs.nonvegPref, i))));

  const option = ({ r, i }: { r: Restaurant; i: MenuItem }, request: string): DishOption | null => {
    const pick: DishPick = { course, ref: itemRef(r, i), name: i.name, request };
    const alone = total(event, prefs, course, [pick], data);
    // Asked for two dishes? Guests share them, so price this one next to the cheapest of the others.
    const shared = partners(request);
    const together = shared.length ? total(event, prefs, course, [pick, ...shared], data) : null;
    const t = alone === null || together === null ? (alone ?? together) : Math.min(alone, together);
    if (t === null) return null; // would need one restaurant too many
    return {
      ...pick,
      restaurantName: r.name, imageUrl: i.imageUrl,
      rating: itemRating(r, i),
      isVeg: i.isVeg,
      jain: i.jain,
      price: i.price,
      serves: i.serves,
      perHead: Math.round(perServing(i) * SHARE[course]),
      over: Math.max(0, t - max),
    };
  };

  // What was asked for: dishes by name, else cuisines, else the best nearby.
  const words = (prefs.dishAsks ?? []).filter((d) => d.course === course).map((d) => d.word);
  const set = prefs.courseCuisine[course];
  const cuisines = course === "dessert" ? [] : set && set !== "any" ? [set] : prefs.cuisines;
  const name = COURSE_LABEL[course].toLowerCase();
  const requests = words.length
    ? words.map((w) => ({ key: w, label: w[0].toUpperCase() + w.slice(1), word: w, match: (i: MenuItem) => i.name.toLowerCase().includes(w) }))
    : cuisines.length
      ? cuisines.map((c) => ({ key: c as string, label: CUISINE_LABEL[c], word: "", match: (i: MenuItem) => i.cuisine === c }))
      : [{ key: "top", label: `Top-rated ${name}`, word: "", match: () => true }];

  const partners = (request: string): DishPick[] =>
    words.length < 2
      ? []
      : requests.flatMap((q) => {
          if (q.key === request) return [];
          const x = usable.filter(({ i }) => q.match(i)).sort((a, b) => perServing(a.i) - perServing(b.i))[0];
          return x ? [{ course, ref: itemRef(x.r, x.i), name: x.i.name, request: q.key }] : [];
        });

  const mine = (prefs.picks ?? []).filter((p) => p.course === course);
  const seen = new Set<string>();
  const groups: Shortlist["groups"] = [];
  if (mine.length) {
    const options = mine.flatMap((p) => {
      const x = all.find(({ r, i }) => itemRef(r, i) === p.ref);
      const o = x && option(x, p.request);
      return o ? [o] : [];
    });
    options.forEach((o) => seen.add(o.ref));
    if (options.length) groups.push({ request: "mine", label: "Already picked", options });
  }
  for (const q of requests) {
    const starts = (i: MenuItem) => Number(Boolean(q.word) && i.name.toLowerCase().startsWith(q.word));
    const found = usable
      .filter(({ r, i }) => q.match(i) && !seen.has(itemRef(r, i)))
      .sort((a, b) => starts(b.i) - starts(a.i) || itemRating(b.r, b.i) - itemRating(a.r, a.i) || perServing(a.i) - perServing(b.i))
      .flatMap((x) => option(x, q.key) ?? []);
    if (!found.length) continue;
    const fits = found.filter((o) => o.over === 0);
    // Nothing fits: say so and show the cheapest, rather than hiding what they asked for.
    const closest = found.filter((o) => o.over > 0).sort((a, b) => a.over - b.over);
    const base = short ? [...fits, ...closest.slice(0, Math.max(0, 3 - fits.length))] : fits.length ? fits : closest.slice(0, 3);
    // The first three cover every guest group that the request can.
    const lead: DishOption[] = [];
    const add = (o?: DishOption) => o && !lead.includes(o) && lead.length < 3 && lead.push(o);
    add(base[0]);
    if (diet.jain > 0) add(base.find((o) => o.isVeg && o.jain === "tagged") ?? base.find((o) => o.isVeg && o.jain !== "no"));
    if (diet.nonveg > 0) add(base.find((o) => !o.isVeg));
    if (diet.veg > 0 && !lead.some((o) => o.isVeg)) add(base.find((o) => o.isVeg));
    const options = [...lead, ...base.filter((o) => !lead.includes(o))].slice(0, PER_GROUP);
    options.forEach((o) => seen.add(o.ref));
    groups.push({
      request: q.key,
      label: q.label,
      note: fits.length || short ? undefined : `Nothing here fits ₹${event.budgetPerHead} a head with the rest of your menu. Closest:`,
      options,
    });
  }
  return { groups, ticked: tick(event, prefs, course, data, groups, words.length > 0), ...(short ? { minPerHead: Math.ceil(floor / event.headcount) } : {}) };
}

/** Tick the best match, plus a dish for any guests it doesn't feed, within budget. */
function tick(event: EventInput, prefs: MenuPrefs, course: Course, data: MenuData, groups: Shortlist["groups"], byName: boolean): string[] {
  const diet = dietOf(event, prefs);
  const { floor, max: budget } = limits(event, prefs, course, data);
  const chosen: DishOption[] = groups.filter((g) => g.request === "mine").flatMap((g) => g.options);
  const lists = groups.filter((g) => g.request !== "mine");
  // Leave later courses their share of what's left, so this one doesn't spend it all.
  const open = prefs.courses.filter((c) => c !== course && LIST_COURSES.includes(c) && !(prefs.picks ?? []).some((p) => p.course === c)).length;
  const cap = floor + Math.max(0, budget - floor) / (open + 1);
  const take = (list: DishOption[]) => {
    const fine = (o: DishOption, max: number) => {
      const t = total(event, prefs, course, [...chosen, o].map(pickOf), data);
      return t !== null && t <= max;
    };
    const free = list.filter((o) => o.over === 0 && !chosen.includes(o));
    const best = free.find((o) => fine(o, cap)) ?? free.find((o) => fine(o, budget));
    if (best) chosen.push(best);
  };
  const veg = (o: DishOption) => o.isVeg;
  const feedsJain = (o: DishOption) => o.isVeg && o.jain !== "no";
  const vegFirst = diet.veg > 0;
  if (byName) for (const g of lists) take(vegFirst && g.options.some(veg) ? g.options.filter(veg) : g.options);
  else if (!chosen.length) {
    const ranked = lists.flatMap((g) => g.options).sort((a, b) => b.rating - a.rating);
    take(vegFirst ? ranked.filter(veg) : diet.jain > 0 && !diet.nonveg ? ranked.filter(feedsJain) : ranked);
  }
  const rest = lists.flatMap((g) => g.options);
  if (chosen.length && diet.jain > 0 && jainNeeded(prefs, course) && !chosen.some(feedsJain))
    take(rest.filter(feedsJain).sort((a, b) => Number(b.jain === "tagged") - Number(a.jain === "tagged")));
  if (chosen.length && diet.nonveg > 0 && course !== "dessert" && !chosen.some((o) => !o.isVeg)) take(rest.filter((o) => !o.isVeg));
  return chosen.map((o) => o.ref);
}

/** Guest groups that the ticked dishes leave out, each with a dish to add. */
export function guestGaps(event: EventInput, prefs: MenuPrefs, course: Course, picks: DishPick[], data: MenuData): GuestGap[] {
  const diet = dietOf(event, prefs);
  const by = assignPicks(picks, diet, data);
  const name = COURSE_LABEL[course].toLowerCase();
  const items = picks.flatMap((p) => data.restaurants.flatMap((r) => r.menu.filter((i) => itemRef(r, i) === p.ref)));
  const missing: DietGroup[] = [];
  if (diet.veg > 0 && !by.veg.length) missing.push("veg");
  if (diet.jain > 0 && jainNeeded(prefs, course) && !by.jain.length) missing.push("jain");
  if (diet.nonveg > 0 && course !== "dessert" && items.every((i) => i.isVeg)) missing.push("nonveg");
  if (!missing.length) return [];

  const words = picks.map((p) => p.request);
  const cuisines = new Set(items.map((i) => i.cuisine));
  const places = new Set(picks.map((p) => p.ref.split("::")[0]));
  return missing.flatMap((group) => {
    const ok = (i: MenuItem) =>
      group === "jain" ? jainOk(i) : group === "veg" ? i.isVeg : prefs.nonvegPref === "any" ? !i.isVeg : nonvegMatch(prefs.nonvegPref, i);
    // Same dish first ("Jain pav bhaji" for pav bhaji), then same cuisine, then a restaurant already delivering.
    const score = (r: Restaurant, i: MenuItem) =>
      (words.some((w) => i.name.toLowerCase().includes(w)) ? 8 : 0) +
      (i.jain === "tagged" && group === "jain" ? 4 : 0) +
      (cuisines.has(i.cuisine) ? 2 : 0) +
      (places.has(r.id) ? 1 : 0);
    const list = data.restaurants
      .flatMap((r) => r.menu.filter((i) => i.course === course && ok(i) && allowed(prefs, i)).map((i) => ({ r, i })))
      .sort((a, b) => score(b.r, b.i) - score(a.r, a.i) || itemRating(b.r, b.i) - itemRating(a.r, a.i));
    const budget = limits(event, prefs, course, data).max;
    let offer: DishOption | null = null;
    for (const { r, i } of list) {
      const pick: DishPick = { course, ref: itemRef(r, i), name: i.name, request: picks[0]?.request ?? "top" };
      const t = total(event, prefs, course, [...picks, pick], data);
      if (t === null) continue;
      const o: DishOption = {
        ...pick,
        restaurantName: r.name, imageUrl: i.imageUrl,
        rating: itemRating(r, i),
        isVeg: i.isVeg,
        jain: i.jain,
        price: i.price,
        serves: i.serves,
        perHead: Math.round(perServing(i) * SHARE[course]),
        over: Math.max(0, t - budget),
      };
      if (o.over === 0) {
        offer = o;
        break;
      }
      if (!offer || o.over < offer.over) offer = o;
    }
    // Veg dishes still feed non-veg guests, so without an alternative in budget there's nothing to ask,
    // unless the organiser asked for chicken or egg: then offer it with what it costs over budget.
    const asked = prefs.nonvegPref === "chicken" || prefs.nonvegPref === "egg";
    if (group === "nonveg" && (!offer || (offer.over > 0 && !asked))) return [];
    const who = `${diet[group]} ${group === "jain" ? "Jain" : GROUP_LABEL[group].toLowerCase()} guest${diet[group] === 1 ? "" : "s"}`;
    const cost = offer ? ` (${offer.restaurantName}, ₹${offer.perHead} a person${offer.over ? `, ₹${offer.over} over budget` : ""})` : "";
    const text =
      group === "nonveg"
        ? `Your ${who} would get the veg ${name}. Add ${offer!.name}${cost} for them?`
        : offer
          ? `This doesn't cover your ${who}. Add ${offer.name}${cost} too?`
          : `This doesn't cover your ${who}, and I couldn't find a ${group === "jain" ? "Jain" : "veg"} ${name} that works with your menu.`;
    return [{ group, people: diet[group], text, offer }];
  });
}

/** Rupees the ticked dishes put the whole menu over its limit (other courses at their cheapest). */
export function picksOver(event: EventInput, prefs: MenuPrefs, course: Course, picks: DishPick[], data: MenuData): number {
  const t = total(event, prefs, course, picks, data);
  return t === null ? 0 : Math.max(0, t - limits(event, prefs, course, data).max);
}

const PLAIN = new Set(
  "veg vegetarian nonveg non jain chicken egg with without and the for our all add want need have must some food dish dishes indian north south chinese street fast snack snacks meal meals starter starters main mains course soup soups dessert desserts sweet drink drinks cold hot dry full mini party pack plate combo serves pcs special fresh made onion garlic cheap budget best good please people guests butter no not".split(" "),
);

/** Dish names in a message, matched against real menus (used when the AI is unavailable). */
export function dishWords(text: string, restaurants: Restaurant[]): string[] {
  const names = restaurants.flatMap((r) => r.menu.filter((i) => i.course !== "drink").map((i) => ` ${i.name.toLowerCase().replace(/[^a-z ]+/g, " ").replace(/\s+/g, " ")} `));
  const out: string[] = [];
  // Skip what they don't want: "no mushrooms", "allergic to peanuts".
  const clean = text.toLowerCase().replace(/\b(no|not|without|avoid|allergic to|don'?t \w+)\s+[a-z ]+/g, " | ");
  for (const part of clean.split(/[^a-z ]+|\band\b|\bor\b|\bwith\b/)) {
    const w = part.split(/\s+/).filter(Boolean);
    for (let k = 0; k < w.length; k++)
      for (let n = Math.min(3, w.length - k); n > 0; n--) {
        const raw = w.slice(k, k + n).join(" ");
        if (w.slice(k, k + n).every((x) => PLAIN.has(x)) || PLAIN.has(w[k])) continue;
        const hit = [raw, raw.replace(/s$/, "")].find((x) => x.length > 2 && names.some((m) => m.includes(` ${x} `)));
        if (!hit) continue;
        out.push(hit);
        k += n - 1;
        break;
      }
  }
  return [...new Set(out)];
}
