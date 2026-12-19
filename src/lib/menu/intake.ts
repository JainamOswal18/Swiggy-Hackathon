import { COURSES, CUISINES, type Course, type Cuisine, type DrinkKind, type EventInput, type MenuPrefs } from "../types";
import { COURSE_LABEL, CUISINE_LABEL } from "./classify";

/**
 * The question-by-question intake. Questions come one at a time; each
 * depends on earlier answers (and on what restaurants near the venue
 * actually serve). Answers can be tapped (chips) or typed; typed answers
 * go through Gemini and may answer several questions at once.
 */

export interface Catalog {
  /** Cuisines that have at least one dish for each course near the venue */
  cuisinesByCourse: Record<Course, Cuisine[]>;
  drinkKinds: DrinkKind[];
  restaurants: number;
}

export interface Chip {
  value: string;
  label: string;
  hint?: string;
  /** Sent as a typed answer (for the AI), not as a fixed choice */
  asText?: boolean;
}

export interface Question {
  id: string;
  text: string;
  multi: boolean;
  chips: Chip[];
  placeholder?: string;
}

export interface IntakeState {
  prefs: MenuPrefs;
  answered: string[];
}

export const DEFAULT_PREFS: MenuPrefs = {
  courses: [],
  cuisines: [],
  courseCuisine: {},
  drinksFrom: "instamart",
  drinkKinds: ["juice", "soft"],
  jainMode: "every",
  nonvegPref: "any",
  priority: "rated",
  mustHave: [],
  avoid: [],
  note: "",
};

export const newIntake = (): IntakeState => ({ prefs: structuredClone(DEFAULT_PREFS), answered: [] });

const SPREADS: Record<string, Course[]> = {
  snacks: ["starter", "drink"],
  meal: ["main"],
  meal_drinks: ["main", "drink"],
  full: ["starter", "main", "dessert", "drink"],
};

const DRINK_LABEL: Record<DrinkKind, string> = { juice: "Juices", soft: "Soft drinks", buttermilk: "Buttermilk", coffee: "Cold coffee" };
const CUISINE_COURSES: Course[] = ["soup", "starter", "main"];

const has = (s: IntakeState, id: string) => s.answered.includes(id);

/** Which of the organiser's cuisines can serve this course nearby */
function cuisinesFor(s: IntakeState, course: Course, cat: Catalog | null): Cuisine[] {
  const offered = cat?.cuisinesByCourse[course] ?? [...CUISINES];
  const chosen = s.prefs.cuisines.length ? s.prefs.cuisines : [...CUISINES];
  return chosen.filter((c) => offered.includes(c));
}

export function nextQuestion(s: IntakeState, ev: EventInput, cat: Catalog | null): Question | null {
  const p = s.prefs;
  if (!has(s, "spread")) {
    return {
      id: "spread",
      text: `What kind of food spread for ${ev.name || "the event"}?`,
      multi: false,
      chips: [
        { value: "snacks", label: "Snacks + drinks" },
        { value: "meal", label: "A proper meal" },
        { value: "meal_drinks", label: "Meal + drinks" },
        { value: "full", label: "Full spread", hint: "starter, main, dessert, drinks" },
        { value: "custom", label: "Let me pick courses" },
      ],
      placeholder: "Or describe it, e.g. “Chinese starters and a North Indian thali”",
    };
  }
  if (!has(s, "courses") && p.courses.length === 0) {
    return {
      id: "courses",
      text: "Which courses? Pick as many as you like.",
      multi: true,
      chips: COURSES.map((c) => ({ value: c, label: COURSE_LABEL[c] })),
    };
  }
  const needsCuisine = p.courses.some((c) => CUISINE_COURSES.includes(c));
  if (needsCuisine && !has(s, "cuisines")) {
    return {
      id: "cuisines",
      text: "Which cuisines does your crowd like? Pick one or more.",
      multi: true,
      chips: [...CUISINES.map((c) => ({ value: c, label: CUISINE_LABEL[c] })), { value: "any", label: "No preference" }],
    };
  }
  // Follow-ups per course: which cuisine goes where, or a warning if none fits.
  for (const course of CUISINE_COURSES) {
    if (!p.courses.includes(course) || has(s, `cuisine_${course}`) || p.courseCuisine[course]) continue;
    const fits = cuisinesFor(s, course, cat);
    const name = COURSE_LABEL[course].toLowerCase();
    if (fits.length === 0 && p.cuisines.length) {
      const offered = cat?.cuisinesByCourse[course] ?? [];
      return {
        id: `cuisine_${course}`,
        text: `None of the ${p.cuisines.map((c) => CUISINE_LABEL[c]).join(" or ")} places near the venue serve ${name}. What should we do?`,
        multi: false,
        chips: [...offered.map((c) => ({ value: c, label: `${CUISINE_LABEL[c]} ${name}` })), { value: "skip", label: `Skip the ${name}` }],
      };
    }
    if (fits.length >= 2 && p.cuisines.length >= 2) {
      return {
        id: `cuisine_${course}`,
        text: `For the ${name}: which cuisine?`,
        multi: false,
        chips: [...fits.map((c) => ({ value: c, label: CUISINE_LABEL[c] })), { value: "any", label: "Any of these" }],
      };
    }
  }
  if (p.courses.includes("drink") && !has(s, "drinks_from")) {
    return {
      id: "drinks_from",
      text: "Drinks from Instamart or from the restaurants?",
      multi: false,
      chips: [
        { value: "instamart", label: "Instamart", hint: "bottles and packs, cheapest" },
        { value: "restaurant", label: "Restaurants", hint: "lassi, cold coffee, fresh" },
      ],
    };
  }
  if (p.courses.includes("drink") && p.drinksFrom === "instamart" && !has(s, "drink_kinds")) {
    const kinds = cat?.drinkKinds.length ? cat.drinkKinds : (Object.keys(DRINK_LABEL) as DrinkKind[]);
    return {
      id: "drink_kinds",
      text: "Which drinks? Pick one or more; we split them evenly.",
      multi: true,
      chips: kinds.map((k) => ({ value: k, label: DRINK_LABEL[k] })),
    };
  }
  if (ev.diet.jain > 0 && !has(s, "jain")) {
    return {
      id: "jain",
      text: `${ev.diet.jain} guests eat Jain food. Should every course have a Jain option?`,
      multi: false,
      chips: [
        { value: "every", label: "Yes, every course" },
        { value: "main", label: "Only the main" },
      ],
    };
  }
  if (ev.diet.nonveg > 0 && p.courses.some((c) => CUISINE_COURSES.includes(c)) && !has(s, "nonveg")) {
    return {
      id: "nonveg",
      text: `What should the ${ev.diet.nonveg} non-veg guests get?`,
      multi: false,
      chips: [
        { value: "chicken", label: "Chicken" },
        { value: "egg", label: "Egg" },
        { value: "any", label: "Either is fine" },
        { value: "veg", label: "Keep it all veg" },
      ],
    };
  }
  if (!has(s, "priority")) {
    return {
      id: "priority",
      text: `Budget is ₹${ev.budgetPerHead} a head. What matters most?`,
      multi: false,
      chips: [
        { value: "rated", label: "Best taste", hint: "top-rated dishes that fit" },
        { value: "value", label: "Stretch the budget", hint: "cheapest good option" },
        { value: "fewest", label: "Fewest deliveries", hint: "fewer restaurants" },
      ],
    };
  }
  if (!has(s, "extra")) {
    return {
      id: "extra",
      text: "Anything else? Allergies, a dish you must have, or something to avoid.",
      multi: false,
      chips: [
        { value: "none", label: "No, that's all" },
        { value: "Someone is allergic to peanuts", label: "Peanut allergy", asText: true },
        { value: "We must have pav bhaji", label: "Must have pav bhaji", asText: true },
        { value: "No mushrooms please", label: "No mushrooms", asText: true },
      ],
      placeholder: "e.g. “2 people allergic to peanuts, and no mushrooms”",
    };
  }
  return null;
}

/** Apply a tapped answer. */
export function applyAnswer(s: IntakeState, qid: string, values: string[]): IntakeState {
  const next: IntakeState = { prefs: structuredClone(s.prefs), answered: [...new Set([...s.answered, qid])] };
  const p = next.prefs;
  const v = values[0];
  switch (qid) {
    case "spread":
      if (v !== "custom") {
        p.courses = SPREADS[v] ?? ["main"];
        next.answered.push("courses");
      }
      break;
    case "courses":
      p.courses = values.filter((x): x is Course => (COURSES as string[]).includes(x));
      if (!p.courses.length) p.courses = ["main"];
      break;
    case "cuisines":
      p.cuisines = values.includes("any") ? [] : values.filter((x): x is Cuisine => (CUISINES as string[]).includes(x));
      break;
    case "drinks_from":
      p.drinksFrom = v === "restaurant" ? "restaurant" : "instamart";
      break;
    case "drink_kinds":
      p.drinkKinds = values.filter((x): x is DrinkKind => x in DRINK_LABEL);
      if (!p.drinkKinds.length) p.drinkKinds = ["juice", "soft"];
      break;
    case "jain":
      p.jainMode = v === "main" ? "main" : "every";
      break;
    case "nonveg":
      p.nonvegPref = (["chicken", "egg", "any", "veg"].includes(v) ? v : "any") as MenuPrefs["nonvegPref"];
      break;
    case "priority":
      p.priority = (["rated", "value", "fewest"].includes(v) ? v : "rated") as MenuPrefs["priority"];
      break;
    case "extra":
      break;
    default:
      if (qid.startsWith("cuisine_")) {
        const course = qid.slice("cuisine_".length) as Course;
        if (v === "skip") p.courses = p.courses.filter((c) => c !== course);
        else p.courseCuisine[course] = (CUISINES as string[]).includes(v) ? (v as Cuisine) : "any";
      }
  }
  return next;
}

/** Fields a typed answer changed → the questions it answered. */
export function answeredBy(patch: Partial<MenuPrefs>): string[] {
  const ids: string[] = [];
  if (patch.courses?.length) ids.push("spread", "courses");
  if (patch.cuisines) ids.push("cuisines");
  for (const c of Object.keys(patch.courseCuisine ?? {})) ids.push(`cuisine_${c}`);
  if (patch.drinksFrom) ids.push("drinks_from");
  if (patch.drinkKinds?.length) ids.push("drink_kinds");
  if (patch.jainMode) ids.push("jain");
  if (patch.nonvegPref) ids.push("nonveg");
  if (patch.priority) ids.push("priority");
  return ids;
}

/** Merge a typed answer's changes into the prefs. */
export function mergePrefs(p: MenuPrefs, patch: Partial<MenuPrefs>): MenuPrefs {
  const out = structuredClone(p);
  // Typed courses add to the ones already chosen (in menu order).
  if (patch.courses?.length) out.courses = COURSES.filter((c) => out.courses.includes(c) || patch.courses!.includes(c));
  if (patch.cuisines) out.cuisines = [...new Set(patch.cuisines)];
  if (patch.courseCuisine) out.courseCuisine = { ...out.courseCuisine, ...patch.courseCuisine };
  if (patch.drinksFrom) out.drinksFrom = patch.drinksFrom;
  if (patch.drinkKinds?.length) out.drinkKinds = patch.drinkKinds;
  if (patch.jainMode) out.jainMode = patch.jainMode;
  if (patch.nonvegPref) out.nonvegPref = patch.nonvegPref;
  if (patch.priority) out.priority = patch.priority;
  if (patch.mustHave?.length) out.mustHave = [...new Set([...out.mustHave, ...patch.mustHave])];
  if (patch.avoid?.length) out.avoid = [...new Set([...out.avoid, ...patch.avoid])];
  if (patch.note) out.note = [out.note, patch.note].filter(Boolean).join(". ");
  // Courses mentioned by cuisine imply the course is wanted.
  for (const c of Object.keys(patch.courseCuisine ?? {}) as Course[]) if (!out.courses.includes(c)) out.courses.push(c);
  return out;
}

/** One-line summary of what we know, for the chat. */
export function summarise(p: MenuPrefs): string {
  const parts = [
    p.courses.map((c) => (p.courseCuisine[c] && p.courseCuisine[c] !== "any" ? `${CUISINE_LABEL[p.courseCuisine[c]!]} ${COURSE_LABEL[c].toLowerCase()}` : COURSE_LABEL[c])).join(", "),
  ];
  if (p.cuisines.length) parts.push(p.cuisines.map((c) => CUISINE_LABEL[c]).join(" / "));
  if (p.courses.includes("drink")) parts.push(`drinks from ${p.drinksFrom === "instamart" ? "Instamart" : "restaurants"}`);
  if (p.mustHave.length) parts.push(`must have ${p.mustHave.join(", ")}`);
  if (p.avoid.length) parts.push(`no ${p.avoid.join(", ")}`);
  return parts.filter(Boolean).join(" · ");
}
