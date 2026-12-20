import "server-only";
import { geminiJSON } from "../gemini";
import { searchInstamartProducts } from "../swiggy";
import {
  COURSES,
  CUISINES,
  type Course,
  type CourseOption,
  type Cuisine,
  type DietGroup,
  type DrinkKind,
  type EventInput,
  type MenuOp,
  type MenuPrefs,
  type MenuResult,
  type Restaurant,
} from "../types";
import { COURSE_LABEL, CUISINE_LABEL } from "./classify";
import type { Question } from "./intake";

const DRINKS: DrinkKind[] = ["juice", "soft", "buttermilk", "coffee"];
const isCourse = (x: unknown): x is Course => (COURSES as unknown[]).includes(x);
const isCuisine = (x: unknown): x is Cuisine => (CUISINES as unknown[]).includes(x);

/* ---------- intake: typed answers ---------- */

interface IntakeAI {
  understood: boolean;
  reply: string;
  courses?: string[];
  cuisines?: string[];
  courseCuisine?: { course: string; cuisine: string }[];
  drinksFrom?: string;
  drinkKinds?: string[];
  jainMode?: string;
  nonvegPref?: string;
  priority?: string;
  mustHave?: string[];
  avoid?: string[];
  note?: string;
}

export async function parseIntakeText(
  event: EventInput,
  prefs: MenuPrefs,
  q: Question,
  text: string,
): Promise<{ patch: Partial<MenuPrefs>; reply: string; understood: boolean; source: "gemini" | "rules"; chips?: string[] }> {
  const prompt = `You help a college club organiser plan event food on Swiggy. Turn their typed answer into structured preferences.

Event: ${event.name || "club event"}, ${event.headcount} people (${event.diet.veg} veg, ${event.diet.jain} Jain, ${event.diet.nonveg} non-veg), budget ₹${event.budgetPerHead} per head.
Known so far: ${JSON.stringify(prefs)}
Current question (${q.id}): "${q.text}"
Choices shown: ${q.chips.map((c) => `${c.value} = ${c.label}`).join("; ")}
Organiser typed: "${text.replace(/"/g, "'")}"

Rules:
- Fill only the fields the text clearly states; omit the rest. The text may answer more than the current question.
- courses: from ${COURSES.join(", ")}. "Snacks" means starter. A meal means main. Drinks/juice/cold drinks means drink.
- cuisines: from ${CUISINES.join(", ")} (north = North Indian, south = South Indian, street = street food like pav bhaji/vada pav/chaat, fastfood = rolls/sandwiches/burgers/pizza).
- courseCuisine: when they tie a cuisine to a course, e.g. "Chinese starters" → {course: starter, cuisine: chinese}.
- drinksFrom: instamart (packaged) or restaurant. drinkKinds from ${DRINKS.join(", ")}.
- jainMode: every (Jain option in every course) or main. nonvegPref: chicken, egg, any, veg (all veg). priority: rated (taste), value (cheap), fewest (fewer restaurants).
- mustHave: every specific dish they say they want, as written on menus, one entry each (e.g. "thali and pav bhaji" → ["thali", "pav bhaji"]). Not cuisines, courses or drinks.
- avoid: single ingredient or dish words to keep off the menu (e.g. "mushroom", "peanut").
- note: allergies or other notes, in a short sentence.
- understood: true if the text answers the current question or adds useful preferences. If it is unclear, understood=false and reply asks one short clarifying question.
- reply: one short, warm sentence acknowledging what you understood. Never mention prices or totals.`;

  const ai = await geminiJSON<IntakeAI>(
    prompt,
    {
      type: "OBJECT",
      properties: {
        understood: { type: "BOOLEAN" },
        reply: { type: "STRING" },
        courses: { type: "ARRAY", items: { type: "STRING", enum: COURSES } },
        cuisines: { type: "ARRAY", items: { type: "STRING", enum: CUISINES } },
        courseCuisine: {
          type: "ARRAY",
          items: {
            type: "OBJECT",
            properties: { course: { type: "STRING", enum: COURSES }, cuisine: { type: "STRING", enum: [...CUISINES, "any"] } },
            required: ["course", "cuisine"],
          },
        },
        drinksFrom: { type: "STRING", enum: ["instamart", "restaurant"] },
        drinkKinds: { type: "ARRAY", items: { type: "STRING", enum: DRINKS } },
        jainMode: { type: "STRING", enum: ["every", "main"] },
        nonvegPref: { type: "STRING", enum: ["chicken", "egg", "any", "veg"] },
        priority: { type: "STRING", enum: ["rated", "value", "fewest"] },
        mustHave: { type: "ARRAY", items: { type: "STRING" } },
        avoid: { type: "ARRAY", items: { type: "STRING" } },
        note: { type: "STRING" },
      },
      required: ["understood", "reply"],
    },
    { tag: "intake" },
  );

  if (!ai) return { ...rulesIntake(q, text), source: "rules" };

  // The model sometimes fills fields the organiser never mentioned. Keep a
  // field only if it answers the current question or the text talks about it.
  const t = text.toLowerCase();
  const said = (qid: string, re: RegExp) => q.id === qid || re.test(t);
  if (!said("priority", /cheap|budget|save|value|afford|tast|rated|rating|best|quality|fewer|few |one restaurant|deliver/)) delete ai.priority;
  if (!said("jain", /jain/)) delete ai.jainMode;
  if (!said("nonveg", /chicken|egg|non.?veg|meat|mutton|all veg|veg only|pure veg|vegetarian/)) delete ai.nonvegPref;
  if (!said("drink_kinds", /juice|soft|cola|coke|pepsi|soda|sprite|buttermilk|chaas|coffee|mango|orange/)) delete ai.drinkKinds;
  if (!said("drinks_from", /instamart|restaurant|packaged|bottle|fresh/)) delete ai.drinksFrom;
  // Naming dishes isn't asking for more courses or cuisines: keep only those they mention.
  if (ai.mustHave?.length && !/spread|everything/.test(t)) {
    const mentions = (words: [string, string][], x: string) => words.some(([id, re]) => id === x && new RegExp(`\\b(?:${re})\\b`, "i").test(t));
    ai.courses = ai.courses?.filter((c) => c === "drink" || q.id === "courses" || mentions(COURSE_WORDS, c));
    ai.cuisines = ai.cuisines?.filter((c) => mentions(CUISINE_WORDS, c));
    ai.courseCuisine = ai.courseCuisine?.filter((x) => mentions(COURSE_WORDS, x.course) && mentions(CUISINE_WORDS, x.cuisine));
    if (!ai.cuisines?.length) delete ai.cuisines;
  }
  // And catch plain statements the model sometimes leaves out.
  if (!ai.drinksFrom && /\binstamart\b/.test(t) && /drink|juice|soda|cola|beverage/.test(t)) ai.drinksFrom = "instamart";
  if (!ai.jainMode && /jain/.test(t) && /only (the )?main|just (the )?main/.test(t)) ai.jainMode = "main";
  // Naming a drink means a drinks course.
  if ((ai.drinkKinds?.length || ai.drinksFrom) && !ai.courses?.includes("drink") && q.id !== "drink_kinds" && q.id !== "drinks_from")
    ai.courses = [...(ai.courses ?? []), "drink"];
  for (const [course, cuisine] of phrasePairs(t)) {
    ai.courses = [...new Set([...(ai.courses ?? []), course])];
    if (!ai.courseCuisine?.some((x) => x.course === course)) ai.courseCuisine = [...(ai.courseCuisine ?? []), { course, cuisine }];
    if (!ai.cuisines?.includes(cuisine)) ai.cuisines = [...(ai.cuisines ?? []), cuisine];
  }

  const patch: Partial<MenuPrefs> = {};
  const courses = (ai.courses ?? []).filter(isCourse);
  if (courses.length) patch.courses = courses;
  if (ai.cuisines?.length) patch.cuisines = ai.cuisines.filter(isCuisine);
  const cc = (ai.courseCuisine ?? []).filter((x) => isCourse(x.course) && (isCuisine(x.cuisine) || x.cuisine === "any"));
  if (cc.length) patch.courseCuisine = Object.fromEntries(cc.map((x) => [x.course, x.cuisine])) as MenuPrefs["courseCuisine"];
  if (ai.drinksFrom === "instamart" || ai.drinksFrom === "restaurant") patch.drinksFrom = ai.drinksFrom;
  const dk = (ai.drinkKinds ?? []).filter((d): d is DrinkKind => (DRINKS as string[]).includes(d));
  if (dk.length) patch.drinkKinds = dk;
  if (ai.jainMode === "every" || ai.jainMode === "main") patch.jainMode = ai.jainMode;
  if (ai.nonvegPref && ["chicken", "egg", "any", "veg"].includes(ai.nonvegPref)) patch.nonvegPref = ai.nonvegPref as MenuPrefs["nonvegPref"];
  if (ai.priority && ["rated", "value", "fewest"].includes(ai.priority)) patch.priority = ai.priority as MenuPrefs["priority"];
  if (ai.mustHave?.length) patch.mustHave = ai.mustHave.map((s) => s.toLowerCase().trim()).filter(Boolean);
  if (ai.avoid?.length) patch.avoid = ai.avoid.map((s) => s.toLowerCase().trim()).filter(Boolean);
  if (ai.note?.trim()) patch.note = ai.note.trim();
  return { patch, reply: ai.reply, understood: ai.understood, source: "gemini" };
}

const CUISINE_WORDS: [Cuisine, string][] = [
  ["north", "north indian|punjabi"],
  ["south", "south indian"],
  ["chinese", "indo.?chinese|chinese"],
  ["street", "street food|chaat"],
  ["biryani", "biryani"],
  ["fastfood", "fast food"],
];
const COURSE_WORDS: [Course, string][] = [
  ["soup", "soups?"],
  ["starter", "starters?|snacks?|appetizers?"],
  ["main", "mains?|main course|meals?|thalis?|lunch|dinner"],
  ["dessert", "desserts?|sweets?"],
];

/** "Chinese starters", "a North Indian main": course–cuisine pairs stated outright. */
export function phrasePairs(text: string): [Course, Cuisine][] {
  const out: [Course, Cuisine][] = [];
  for (const [cuisine, cw] of CUISINE_WORDS)
    for (const [course, sw] of COURSE_WORDS)
      if (new RegExp(`\\b(?:${cw})\\s+(?:[a-z]+\\s+){0,1}(?:${sw})\\b`, "i").test(text)) out.push([course, cuisine]);
  return out;
}

/** Without Gemini: match the shown choices by name; anything else becomes a note. */
function rulesIntake(q: Question, text: string): { patch: Partial<MenuPrefs>; reply: string; understood: boolean; chips?: string[] } {
  const t = text.toLowerCase();
  const hits = q.chips.filter((c) => !c.asText && (t.includes(c.label.toLowerCase()) || t.includes(c.value.toLowerCase())));
  if (q.id === "extra") return { patch: { note: text }, reply: "Noted, I'll keep that in mind.", understood: true };
  if (!hits.length) return { patch: {}, reply: "Sorry, I didn't catch that. Could you tap one of the options?", understood: false };
  return { patch: {}, chips: hits.map((h) => h.value), reply: "Got it.", understood: true };
}

/* ---------- menu chat ---------- */

interface FlatOp {
  op: string;
  courseId?: string;
  optionId?: string;
  course?: string;
  cuisine?: string;
  keyword?: string;
  source?: string;
  group?: string;
  qty?: number;
  priority?: string;
  mode?: string;
  pref?: string;
  amount?: number;
  perHead?: number;
  productId?: string;
}

const OP_NAMES = [
  "pick",
  "add_course",
  "remove_course",
  "set_cuisine",
  "set_keyword",
  "set_qty",
  "set_source",
  "set_priority",
  "set_jain_mode",
  "set_nonveg",
  "avoid",
  "unlock",
  "cheaper",
  "set_budget",
  "instamart_add",
  "instamart_change",
  "instamart_qty",
];

export async function chatEdit(
  event: EventInput,
  result: MenuResult,
  options: Record<string, CourseOption[]>,
  restaurants: Restaurant[],
  message: string,
  history: { role: "user" | "assistant"; text: string }[],
): Promise<{ reply: string; ops: MenuOp[]; source: "gemini" | "rules" }> {
  const plan = result.plan;
  const menu = (plan.courses ?? []).map((c) => ({
    courseId: c.id,
    course: COURSE_LABEL[c.course],
    cuisine: CUISINE_LABEL[c.cuisine],
    from: c.source === "instamart" ? "Instamart" : c.from.join(", "),
    dishes: [
      ...c.lines.map((l) => ({ dish: l.name, restaurant: l.restaurantName, for: l.groupLabel ?? l.group, people: l.people, qty: l.qty, jain: l.jain })),
      ...c.drinks.map((d) => ({ dish: d.name, restaurant: "Instamart", for: "Everyone", packs: d.qty, productId: d.productId })),
    ],
    notes: c.notes,
  }));
  const opts = Object.fromEntries(
    Object.entries(options).map(([cid, list]) => [
      cid,
      list.map((o) => ({ optionId: o.id, dish: o.label, restaurant: o.restaurantName, about: o.detail, rating: o.rating, priceChange: o.delta, current: o.current })),
    ]),
  );

  const prompt = `You are "Ask Swiggy", editing a college club's event food menu on Swiggy. Turn the organiser's message into edit operations.

Event: ${event.headcount} people (${event.diet.veg} veg, ${event.diet.jain} Jain, ${event.diet.nonveg} non-veg). Budget ₹${event.budgetPerHead} per head = ₹${plan.budget}. Current total ₹${plan.total} (${result.over > 0 ? `₹${result.over} over budget` : `₹${plan.budget - plan.total} left`}).
Priority: ${result.spec.priority}. Jain rule: ${result.spec.jainMode}. Non-veg preference: ${result.spec.nonvegPref}. Avoiding: ${result.spec.avoid.join(", ") || "nothing"}.

Current menu (JSON): ${JSON.stringify(menu)}

Instamart supplies and extras (JSON): ${JSON.stringify((plan.supplies?.lines ?? []).filter((l) => l.course !== "drink").map((l) => ({ item: l.name, pack: l.packLabel, packs: l.qty, productId: l.productId })))}

Alternatives per course (JSON; priceChange is the exact change to the total if chosen): ${JSON.stringify(opts)}

Restaurants nearby: ${restaurants.map((r) => `${r.name} (${r.cuisine}, ${r.rating}★)`).join("; ")}

Recent chat: ${history.slice(-6).map((h) => `${h.role}: ${h.text}`).join(" | ") || "none"}

Organiser: "${message.replace(/"/g, "'")}"

Operations:
- pick {courseId, optionId}: switch a course to an alternative (optionId from that course's list).
- set_cuisine {courseId, cuisine: ${[...CUISINES, "any"].join("|")}}: change a course's cuisine and let the planner choose.
- set_keyword {courseId, keyword}: a specific dish by name, e.g. "pav bhaji".
- add_course {course: ${COURSES.join("|")}, cuisine?, keyword?, source?: restaurant|instamart}; remove_course {courseId}.
- set_qty {courseId, group: jain|veg|nonveg, qty}: units of that course's dish for a group.
- set_source {courseId, source: restaurant|instamart}: for drinks.
- set_priority {priority: rated|value|fewest}; set_jain_mode {mode: every|main}; set_nonveg {pref: chicken|egg|any|veg}.
- avoid {keyword}: keep an ingredient or dish off the menu.
- cheaper {amount?, courseId?}: when asked to cut cost or save money ("save 500", "make the starter cheaper").
- set_budget {perHead}: only if they give a new per-head budget.
- unlock {courseId}: let the planner choose that course again.
- instamart_add {keyword, qty?}: add something from Instamart by search words, e.g. "ice", "paper bowls", "chips", "cake" (qty = packs, only if they say).
- instamart_change {productId, keyword}: replace an Instamart item (a drink or supply, productId from the data) with a new product. keyword is required: search words for the NEW product, e.g. "change the cola to lemon soda" → keyword "lemon soda".
- instamart_qty {productId, qty}: set the packs of an Instamart item; qty 0 removes it.

Rules: Prefer "pick" when an alternative matches the request. When they ask to save or cut a rupee amount, or just to make it cheaper, use "cheaper" (with amount if given), not "pick". Use several operations if needed. If the message is only a question, answer it from the data with no operations. If it can't be done, say why with no operations.
reply: one or two short, friendly sentences saying what you changed or answering. Do not state new totals or do arithmetic; the app shows the new total.`;

  const ai = await geminiJSON<{ reply: string; ops: FlatOp[] }>(
    prompt,
    {
      type: "OBJECT",
      properties: {
        reply: { type: "STRING" },
        ops: {
          type: "ARRAY",
          items: {
            type: "OBJECT",
            properties: {
              op: { type: "STRING", enum: OP_NAMES },
              courseId: { type: "STRING" },
              optionId: { type: "STRING" },
              course: { type: "STRING", enum: COURSES },
              cuisine: { type: "STRING", enum: [...CUISINES, "any"] },
              keyword: { type: "STRING" },
              source: { type: "STRING", enum: ["restaurant", "instamart"] },
              group: { type: "STRING", enum: ["jain", "veg", "nonveg"] },
              qty: { type: "NUMBER" },
              priority: { type: "STRING", enum: ["rated", "value", "fewest"] },
              mode: { type: "STRING", enum: ["every", "main"] },
              pref: { type: "STRING", enum: ["chicken", "egg", "any", "veg"] },
              amount: { type: "NUMBER" },
              perHead: { type: "NUMBER" },
              productId: { type: "STRING" },
            },
            required: ["op"],
          },
        },
      },
      required: ["reply", "ops"],
    },
    { tag: "menu chat", timeoutMs: 25000 },
  );
  if (!ai) return { ...rulesChat(result, message), source: "rules" };
  const ids = new Set((plan.courses ?? []).map((c) => c.id));
  const imIds = new Set((plan.supplies?.lines ?? []).map((l) => l.productId));
  const ops: MenuOp[] = [];
  for (const f of ai.ops) {
    const op = f.op.startsWith("instamart_") ? await instamartOp(f, imIds, message) : toOp(f, ids, options);
    if (op) ops.push(op);
    else console.warn("menu chat: dropped op", JSON.stringify(f));
  }
  // Never claim an edit that didn't hold up.
  if (ai.ops.length && !ops.length) return { reply: "Sorry, I couldn't make that change. Try Change order on the menu, or say it another way.", ops, source: "gemini" };
  return { reply: ai.reply, ops, source: "gemini" };
}

/** Instamart edits from chat: search words → the first product Instamart finds. */
async function instamartOp(f: FlatOp, imIds: Set<string>, message: string): Promise<MenuOp | null> {
  const qty = typeof f.qty === "number" && f.qty >= 0 && f.qty <= 200 ? Math.round(f.qty) : undefined;
  if (f.op === "instamart_qty") return f.productId && imIds.has(f.productId) && qty !== undefined ? { op: "im_qty", productId: f.productId, qty } : null;
  // If the model left out the search words, take what follows "to" / "with" / "for" in the message.
  const words = f.keyword?.trim() || message.match(/\b(?:to|with|for)\s+(?:a |an |some )?([a-z][a-z0-9 .]{1,40}?)(?:\s+(?:instead|please|from instamart))?[.!?]*$/i)?.[1]?.trim();
  if (!words) return null;
  const { products } = await searchInstamartProducts(words).catch(() => ({ products: [] }));
  const found = products.find((p) => p.id !== f.productId);
  if (!found) return null;
  if (f.op === "instamart_add") return { op: "im_add", product: found, qty: qty && qty > 0 ? qty : undefined };
  if (f.op === "instamart_change") return f.productId && imIds.has(f.productId) ? { op: "im_replace", productId: f.productId, product: found } : null;
  return null;
}

/** Flat op from the model → a checked MenuOp (or null if it doesn't hold up). */
function toOp(f: FlatOp, ids: Set<string>, options: Record<string, CourseOption[]>): MenuOp | null {
  const cid = f.courseId && ids.has(f.courseId) ? f.courseId : undefined;
  switch (f.op) {
    case "pick": {
      const opt = cid ? options[cid]?.find((o) => o.id === f.optionId) : undefined;
      return cid && opt ? { op: "pick", courseId: cid, picks: opt.picks } : null;
    }
    case "add_course":
      return isCourse(f.course)
        ? {
            op: "add_course",
            course: f.course,
            cuisine: isCuisine(f.cuisine) || f.cuisine === "any" ? (f.cuisine as Cuisine | "any") : undefined,
            keyword: f.keyword?.toLowerCase(),
            source: f.source === "instamart" || f.source === "restaurant" ? f.source : undefined,
          }
        : null;
    case "remove_course":
      return cid ? { op: "remove_course", courseId: cid } : null;
    case "set_cuisine":
      return cid && (isCuisine(f.cuisine) || f.cuisine === "any") ? { op: "set_cuisine", courseId: cid, cuisine: f.cuisine as Cuisine | "any" } : null;
    case "set_keyword":
      return cid && f.keyword?.trim() ? { op: "set_keyword", courseId: cid, keyword: f.keyword.toLowerCase().trim() } : null;
    case "set_qty":
      return cid && ["jain", "veg", "nonveg"].includes(f.group ?? "") && typeof f.qty === "number" && f.qty >= 0 && f.qty <= 500
        ? { op: "set_qty", courseId: cid, group: f.group as DietGroup, qty: f.qty }
        : null;
    case "set_source":
      return cid && (f.source === "restaurant" || f.source === "instamart") ? { op: "set_source", courseId: cid, source: f.source } : null;
    case "set_priority":
      return ["rated", "value", "fewest"].includes(f.priority ?? "") ? { op: "set_priority", priority: f.priority as "rated" | "value" | "fewest" } : null;
    case "set_jain_mode":
      return f.mode === "every" || f.mode === "main" ? { op: "set_jain_mode", mode: f.mode } : null;
    case "set_nonveg":
      return ["chicken", "egg", "any", "veg"].includes(f.pref ?? "") ? { op: "set_nonveg", pref: f.pref as MenuPrefs["nonvegPref"] } : null;
    case "avoid":
      return f.keyword?.trim() ? { op: "avoid", keyword: f.keyword.toLowerCase().trim() } : null;
    case "unlock":
      return cid ? { op: "unlock", courseId: cid } : null;
    case "cheaper":
      return { op: "cheaper", amount: typeof f.amount === "number" && f.amount > 0 ? f.amount : undefined, courseId: cid };
    case "set_budget":
      return typeof f.perHead === "number" && f.perHead >= 20 && f.perHead <= 2000 ? { op: "set_budget", perHead: f.perHead } : null;
  }
  return null;
}

/** Without Gemini: the commonest requests by keyword. */
function rulesChat(result: MenuResult, message: string): { reply: string; ops: MenuOp[] } {
  const t = message.toLowerCase();
  const courses = result.plan.courses ?? [];
  const named = courses.find((c) => t.includes(c.course) || t.includes(COURSE_LABEL[c.course].toLowerCase()));
  const amount = Number(t.match(/(\d{2,5})/)?.[1]);
  if (/cheap|save|cut|reduce|lower|budget/.test(t))
    return { reply: "Here's a cheaper version.", ops: [{ op: "cheaper", amount: Number.isFinite(amount) ? amount : undefined, courseId: named?.id }] };
  if (/remove|skip|drop|no more/.test(t) && named) return { reply: `Removed the ${COURSE_LABEL[named.course].toLowerCase()}.`, ops: [{ op: "remove_course", courseId: named.id }] };
  const add = COURSES.find((c) => t.includes(c) || t.includes(COURSE_LABEL[c].toLowerCase()));
  if (/add|include|also/.test(t) && add) return { reply: `Added a ${COURSE_LABEL[add].toLowerCase()}.`, ops: [{ op: "add_course", course: add }] };
  const cuisine = CUISINES.find((c) => t.includes(CUISINE_LABEL[c].toLowerCase()) || t.includes(c));
  if (cuisine && named) return { reply: `Switched the ${COURSE_LABEL[named.course].toLowerCase()} to ${CUISINE_LABEL[cuisine]}.`, ops: [{ op: "set_cuisine", courseId: named.id, cuisine }] };
  return { reply: "The AI assistant is unavailable right now. Use Change order and Add course on the menu, or try a simpler request.", ops: [] };
}
