export type DietGroup = "jain" | "veg" | "nonveg";

/** Courses an event menu is built from */
export type Course = "soup" | "starter" | "main" | "dessert" | "drink";
export const COURSES: Course[] = ["soup", "starter", "main", "dessert", "drink"];

export type Cuisine = "north" | "south" | "chinese" | "street" | "biryani" | "fastfood";
export const CUISINES: Cuisine[] = ["north", "south", "chinese", "street", "biryani", "fastfood"];

export type DrinkKind = "juice" | "soft" | "buttermilk" | "coffee";

/** How we know an item is Jain-safe. "tagged" = the restaurant lists it under
 * "Related to Jain" or labels it "No Onion No Garlic". "inferred" = only its
 * name or description suggests it, so the organiser must confirm. */
export type JainStatus = "tagged" | "inferred" | "no";

export interface MenuItem {
  id: string;
  name: string;
  price: number;
  isVeg: boolean;
  jain: JainStatus;
  /** Shows the "No Onion No Garlic" label */
  nong: boolean;
  description: string;
  /** People one unit feeds */
  serves: number;
  rating?: number;
  course: Course;
  cuisine: Cuisine;
  /** Course and cuisine were guessed from the name (live menus); Gemini may correct them */
  guessed?: boolean;
  imageUrl?: string;
}

export interface Restaurant {
  id: string;
  name: string;
  cuisine: string;
  rating: number;
  ratingCount: string;
  area: string;
  distanceKm: number;
  etaMins: number;
  deliveryFee: number;
  costForTwo: number;
  /** Most meals the kitchen takes in one order */
  maxMealsPerOrder: number;
  pureVeg: boolean;
  offer?: string;
  /** Placeholder art colour until real images come from the MCP */
  hue: string;
  emoji: string;
  imageUrl?: string;
  menu: MenuItem[];
}

export interface Product {
  id: string;
  name: string;
  packLabel: string;
  price: number;
  /** Units in one pack */
  unitsPerPack: number;
  /** Units needed per attendee */
  perPerson: number;
  emoji: string;
  imageUrl?: string;
  /** Plates, cups etc. are "supply" (sized to headcount); drinks are sold by serving (250 ml); "other" is anything added from search */
  category?: "supply" | "drink" | "other";
  drinkKind?: DrinkKind;
  /** Pack size as Instamart writes it, e.g. "1 l" (sandbox stub only) */
  qtyDesc?: string;
}

export interface EventInput {
  clubName: string;
  name: string;
  date: string;
  time: string;
  venue: string;
  headcount: number;
  budgetPerHead: number;
  diet: Record<DietGroup, number>;
  note: string;
  supplies: boolean;
}

export interface PlanLine {
  itemId: string;
  name: string;
  imageUrl?: string;
  group: DietGroup;
  /** Shown instead of the group name when several groups share the line */
  groupLabel?: string;
  course: Course;
  qty: number;
  unitPrice: number;
  total: number;
  people: number;
  isVeg: boolean;
  jain: JainStatus;
  nong: boolean;
  /** A veg item given to the non-veg group to fit the budget */
  fallback: boolean;
}

export interface RestaurantOrder {
  restaurantId: string;
  restaurantName: string;
  rating: number;
  etaMins: number;
  emoji: string;
  hue: string;
  imageUrl?: string;
  lines: PlanLine[];
  itemTotal: number;
  deliveryFee: number;
  platformFee: number;
  gst: number;
  total: number;
}

export interface SuppliesLine {
  productId: string;
  course?: "drink";
  /** Added by the organiser from Instamart search */
  added?: boolean;
  /** People (or servings) one pack covers; only for items sized per person */
  unitsPerPack?: number;
  name: string;
  packLabel: string;
  emoji: string;
  qty: number;
  unitPrice: number;
  total: number;
}

export interface SuppliesOrder {
  lines: SuppliesLine[];
  itemTotal: number;
  handlingFee: number;
  total: number;
}

export interface Plan {
  id: string;
  label: string;
  orders: RestaurantOrder[];
  supplies: SuppliesOrder | null;
  total: number;
  budget: number;
  perHead: number;
  notes: string[];
  /** Items the organiser must confirm (inferred Jain) */
  confirm: string[];
  /** The menu, course by course (same lines as orders, grouped for display) */
  courses?: CourseView[];
}

export type PlanResult =
  | { ok: true; budget: number; plans: Plan[] }
  | {
      ok: false;
      budget: number;
      minTotal: number;
      shortBy: number;
      suggestBudgetPerHead: number;
      suggestHeadcount: number;
    };

/* ---------- Menu builder ---------- */

export type Priority = "value" | "rated" | "fewest";

/** What the organiser told us in the question-by-question intake */
export interface MenuPrefs {
  courses: Course[];
  cuisines: Cuisine[];
  /** Cuisine per course, when more than one cuisine was picked */
  courseCuisine: Partial<Record<Course, Cuisine | "any">>;
  drinksFrom: "instamart" | "restaurant";
  drinkKinds: DrinkKind[];
  /** "every": a Jain option in every course; "main": a Jain main is enough */
  jainMode: "every" | "main";
  nonvegPref: "chicken" | "egg" | "any" | "veg";
  priority: Priority;
  /** Dishes they asked for by name, e.g. "pav bhaji" */
  mustHave: string[];
  /** The same dishes, with the course that serves them near the venue */
  dishAsks?: { word: string; course: Course }[];
  /** Dishes the organiser ticked in the chat */
  picks?: DishPick[];
  /** Guest groups the organiser chose not to serve in a course */
  skips?: Partial<Record<Course, DietGroup[]>>;
  /** Words to keep off the menu, e.g. "mushroom" */
  avoid: string[];
  /** Allergy and other notes for the menu check */
  note: string;
}

/** A dish ticked in the chat */
export interface DishPick {
  course: Course;
  /** "restaurantId::itemId" */
  ref: string;
  name: string;
  /** What it was picked for: a dish word, a cuisine or "top" */
  request: string;
}

/** A dish offered in the chat */
export interface DishOption extends DishPick {
  restaurantName: string;
  imageUrl?: string;
  rating: number;
  isVeg: boolean;
  jain: JainStatus;
  /** Menu price of one unit, and how many people it feeds */
  price: number;
  serves: number;
  /** Cost of this dish for one guest */
  perHead: number;
  /** Whole-event rupees over the budget if chosen; 0 when it fits */
  over: number;
}

/** Guests that the ticked dishes don't feed, with a dish that would */
export interface GuestGap {
  group: DietGroup;
  people: number;
  text: string;
  offer: DishOption | null;
}

/** One course of the menu as the organiser wants it; unset fields are chosen by the solver */
export interface CourseSpec {
  id: string;
  course: Course;
  cuisine: Cuisine | "any";
  /** With cuisine "any": limit to these (the cuisines the organiser picked) */
  allowed?: Cuisine[];
  source: "restaurant" | "instamart";
  /** Prefer dishes whose name contains this */
  keyword?: string;
  /** Picks the organiser locked in: diet group → "restaurantId::itemId" (or product id for Instamart) */
  picks?: Partial<Record<DietGroup, string>>;
  /** The organiser chose these dishes: never replace them without asking */
  chosen?: boolean;
  /** Diet groups this dish is for, when several share a course; unset = all */
  feeds?: DietGroup[];
  /** Diet groups the organiser chose not to serve in this course */
  skips?: DietGroup[];
  /** Quantities the organiser set by hand */
  qty?: Partial<Record<DietGroup, number>>;
  drinkKinds?: DrinkKind[];
}

export interface MenuSpec {
  courses: CourseSpec[];
  priority: Priority;
  jainMode: "every" | "main";
  nonvegPref: MenuPrefs["nonvegPref"];
  avoid: string[];
  /** Allergy and other notes; Gemini removes clashing dishes */
  note: string;
  /** The organiser's changes to the Instamart order */
  instamart?: InstamartEdits;
}

export interface InstamartEdits {
  /** Packs set by hand; 0 removes the item */
  qty?: Record<string, number>;
  /** Product swapped for another: from id → to id */
  replace?: Record<string, string>;
  /** Product ids added from search, in the order added */
  add?: string[];
  /** Details of every product picked from search (so it can be priced) */
  products?: Product[];
}

export interface CourseView {
  id: string;
  course: Course;
  cuisine: Cuisine | "any";
  source: "restaurant" | "instamart";
  /** Restaurant names serving this course */
  from: string[];
  lines: (PlanLine & { restaurantName: string })[];
  /** Instamart drink lines */
  drinks: SuppliesLine[];
  /** Item cost of the course (before fees) */
  cost: number;
  notes: string[];
  /** True when the organiser locked a choice here */
  locked: boolean;
}

/** One alternative for a course, with what it does to the total */
export interface CourseOption {
  id: string;
  label: string;
  cuisine?: Cuisine;
  restaurantName: string;
  imageUrl?: string;
  detail: string;
  perHead: number;
  delta: number;
  rating?: number;
  current: boolean;
  picks: Partial<Record<DietGroup, string>>;
}

/** A change to the menu. The buttons and the chat both make these. */
export type MenuOp =
  | { op: "pick"; courseId: string; picks: Partial<Record<DietGroup, string>> }
  | { op: "add_course"; course: Course; cuisine?: Cuisine | "any"; keyword?: string; source?: "restaurant" | "instamart" }
  | { op: "remove_course"; courseId: string }
  | { op: "set_cuisine"; courseId: string; cuisine: Cuisine | "any" }
  | { op: "set_keyword"; courseId: string; keyword: string }
  | { op: "set_qty"; courseId: string; group: DietGroup; qty: number }
  | { op: "set_source"; courseId: string; source: "restaurant" | "instamart" }
  | { op: "set_priority"; priority: Priority }
  | { op: "set_jain_mode"; mode: "every" | "main" }
  | { op: "set_nonveg"; pref: MenuPrefs["nonvegPref"] }
  | { op: "avoid"; keyword: string }
  | { op: "unlock"; courseId: string }
  | { op: "cheaper"; amount?: number; courseId?: string }
  | { op: "set_budget"; perHead: number }
  | { op: "im_qty"; productId: string; qty: number }
  | { op: "im_replace"; productId: string; product: Product }
  | { op: "im_add"; product: Product; qty?: number };

export interface Suggestion {
  label: string;
  saves: number;
  ops: MenuOp[];
  /** The individual changes, for "Make it fit" */
  details?: string[];
}

export interface MenuResult {
  plan: Plan;
  over: number;
  suggestions: Suggestion[];
  /** The organiser's picks can't all be ordered together; they decide what changes */
  conflict?: { text: string; fixes: Suggestion[] };
  spec: MenuSpec;
}
