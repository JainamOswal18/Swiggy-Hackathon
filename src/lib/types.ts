export type DietGroup = "jain" | "veg" | "nonveg";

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
  kind: "main" | "side";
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
  group: DietGroup;
  kind: "main" | "side";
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
