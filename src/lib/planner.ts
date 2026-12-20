import type { DietGroup, MenuItem, Plan, PlanLine, Product, Restaurant, RestaurantOrder, SuppliesOrder } from "./types";

/**
 * Pricing shared by the menu solver, checkout and the bill. All money is
 * worked out here in plain code; the AI never does arithmetic.
 */

export const PLATFORM_FEE = 10;
export const GST_RATE = 0.05;
export const INSTAMART_HANDLING_FEE = 15;
/** Most separate restaurant deliveries one event should juggle */
export const MAX_RESTAURANTS = 4;

export const GROUP_LABEL: Record<DietGroup, string> = {
  jain: "Jain",
  veg: "Veg",
  nonveg: "Non-veg",
};

export const perServing = (i: MenuItem) => i.price / i.serves;

/** Plates, cups, spoons, napkins and water for everyone (drinks are a menu course). */
export function sizeSupplies(headcount: number, products: Product[]): SuppliesOrder {
  const lines = products
    .filter((p) => p.category !== "drink")
    .map((p) => {
      const qty = Math.ceil((headcount * p.perPerson) / p.unitsPerPack);
      return { productId: p.id, name: p.name, packLabel: p.packLabel, emoji: p.emoji, qty, unitPrice: p.price, total: qty * p.price, unitsPerPack: p.unitsPerPack };
    });
  const itemTotal = lines.reduce((s, l) => s + l.total, 0);
  return { lines, itemTotal, handlingFee: INSTAMART_HANDLING_FEE, total: itemTotal + INSTAMART_HANDLING_FEE };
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

/** Name for the Instamart order: it carries drinks as well when the menu has them. */
export function instamartLabel(plan: Plan): string {
  return plan.supplies?.lines.some((l) => l.course === "drink") ? "Instamart: drinks & supplies" : "Instamart supplies";
}
