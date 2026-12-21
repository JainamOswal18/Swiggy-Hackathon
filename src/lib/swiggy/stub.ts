import "server-only";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import type { Restaurant } from "../types";
import { INSTAMART_CATALOG, RESTAURANTS } from "./mock-data";
import { matchProducts } from "./match";

/**
 * Local stand-in for Swiggy's Food and Instamart MCP servers, for
 * building without production access. Same tool names and response
 * shapes as the real servers (as observed on 19 Dec 2026), seeded with
 * Pune sample data. Orders here are fake and in memory only.
 */

const ADDRESS = {
  id: "stub-addr-club-hq",
  addressLine: "Seminar Hall, Shivajinagar, Pune 411005",
  phoneNumber: "98XXXXXX10",
  addressCategory: "Other",
  addressTag: "Club HQ",
};

const GST = 0.05;
const PLATFORM_FEE = 10;

type Cart = { restaurantId: string; items: { menu_item_id: string; quantity: number }[] } | null;
type ImCart = { spinId: string; quantity: number }[];
type Order = { orderId: string; domain: "food" | "im"; restaurantName: string; to_pay: number; placedAt: number };

// One shared in-memory state for the whole dev server (single demo user).
const g = globalThis as unknown as { __swiggyStub?: { cart: Cart; imCart: ImCart; orders: Order[] } };
const state = (g.__swiggyStub ??= { cart: null, imCart: [], orders: [] });

function reply(data: unknown, summary: string) {
  return {
    content: [{ type: "text" as const, text: summary }],
    structuredContent: data as Record<string, unknown>,
  };
}

const fail = (message: string) => reply({ success: false, error: { message } }, message);

function restaurantSummary(r: Restaurant) {
  return {
    id: r.id,
    name: r.name,
    cuisines: r.cuisine.split(",").map((c) => c.trim()),
    avgRating: r.rating,
    totalRatings: r.ratingCount,
    costForTwo: `₹${r.costForTwo} for two`,
    areaName: r.area,
    distanceKm: r.distanceKm,
    deliveryTimeMinutes: r.etaMins,
    deliveryTimeRange: `${r.etaMins - 5}-${r.etaMins} MINS`,
    availabilityStatus: "OPEN",
    veg: r.pureVeg,
    offer: r.offer,
  };
}

/** Relevance to a search, like Swiggy's: the name or cuisine (2), else a dish name (1), else 0. */
function relevance(r: Restaurant, query: string) {
  const q = query.toLowerCase().trim();
  const words = q.split(/\s+/).filter(Boolean);
  const head = `${r.name} ${r.cuisine}`.toLowerCase();
  if (head.includes(q) || words.every((w) => head.includes(w))) return 2;
  const dishes = r.menu.map((i) => i.name).join(" ").toLowerCase();
  return dishes.includes(q) ? 1 : 0;
}

/** Menu in Swiggy's shape. Jain-tagged dishes also sit in a "Related to Jain" section, like the app. */
function menuCategories(r: Restaurant) {
  const item = (i: Restaurant["menu"][number]) => ({
    id: i.id,
    name: i.name,
    description: i.description,
    price: i.price,
    inStock: 1,
    isVeg: i.isVeg,
    rating: i.rating?.toFixed(1),
    imageUrl: i.imageUrl,
    hasVariants: false,
    hasAddons: false,
  });
  const cats: { title: string; items: ReturnType<typeof item>[] }[] = [];
  const jain = r.menu.filter((i) => i.jain === "tagged");
  if (jain.length) cats.push({ title: "Related to Jain", items: jain.map(item) });
  // Every dish also sits in its course section, as in the Swiggy app.
  const sections: [string, Restaurant["menu"][number]["course"]][] = [
    ["Soups", "soup"],
    ["Starters", "starter"],
    ["Main Course", "main"],
    ["Desserts", "dessert"],
    ["Beverages", "drink"],
  ];
  for (const [title, course] of sections) {
    const items = r.menu.filter((i) => i.course === course);
    if (items.length) cats.push({ title, items: items.map(item) });
  }
  return cats;
}

function priceCart(r: Restaurant, items: { menu_item_id: string; quantity: number }[]) {
  const lines = items.map((c) => {
    const m = r.menu.find((i) => i.id === c.menu_item_id);
    if (!m) throw new Error(`Invalid menu_item_id ${c.menu_item_id}`);
    return { menu_item_id: m.id, name: m.name, quantity: c.quantity, price: m.price, total: m.price * c.quantity, isVeg: m.isVeg };
  });
  const item_total = lines.reduce((s, l) => s + l.total, 0);
  const taxes_and_charges = Math.round(item_total * GST) + PLATFORM_FEE;
  return {
    items: lines,
    item_count: lines.reduce((s, l) => s + l.quantity, 0),
    pricing: { item_total, delivery_charge: r.deliveryFee, taxes_and_charges, to_pay: item_total + r.deliveryFee + taxes_and_charges },
  };
}

const newOrderId = (prefix: "F" | "IM") =>
  `STUB-${prefix}-${Date.now().toString(36).toUpperCase()}${Math.random().toString(36).slice(2, 4).toUpperCase()}`;

/** Rebuilds an order from its id (the id carries its time), for server instances that didn't place it. */
function orderFromId(orderId: string): Order | null {
  const m = /^STUB-(F|IM)-([0-9A-Z]+)$/.exec(orderId);
  if (!m) return null;
  const placedAt = parseInt(m[2].slice(0, -2), 36);
  if (!Number.isFinite(placedAt)) return null;
  return { orderId, domain: m[1] === "F" ? "food" : "im", restaurantName: "", to_pay: 0, placedAt };
}

/** Demo-speed tracking: each order moves along over about a minute. */
function trackStatus(o: Order) {
  const s = (Date.now() - o.placedAt) / 1000;
  const steps: [string, number][] =
    o.domain === "im"
      ? [["ORDER_PLACED", 8], ["PACKED", 20], ["OUT_FOR_DELIVERY", 40], ["DELIVERED", Infinity]]
      : [["ORDER_PLACED", 12], ["PREPARING", 35], ["OUT_FOR_DELIVERY", 60], ["DELIVERED", Infinity]];
  const idx = steps.findIndex(([, until]) => s < until);
  return {
    orderId: o.orderId,
    orderStatus: steps[idx][0],
    progressPercentage: Math.round(((idx + 1) / steps.length) * 100),
    etaText: idx === steps.length - 1 ? "Delivered" : `${Math.max(1, Math.round((steps[2][1] - s) / 6))} mins`,
  };
}

const location = {
  addressId: z.string().optional(),
  latitude: z.number().optional(),
  longitude: z.number().optional(),
};

export function buildStubServer(server: "food" | "im") {
  const mcp = new McpServer({ name: `swiggy-${server}-stub`, version: "0.1.0" });

  mcp.registerTool(
    "get_addresses",
    { description: "Saved delivery addresses", inputSchema: { page: z.number().optional(), pageSize: z.number().optional() } },
    async () => reply({ addresses: [ADDRESS], pagination: { page: 1, hasMore: false } }, "1 saved address"),
  );

  if (server === "food") {
    mcp.registerTool(
      "search_restaurants",
      { description: "Search restaurants near an address", inputSchema: { query: z.string(), offset: z.number().optional(), ...location } },
      async ({ query }) => {
        const scored = RESTAURANTS.map((r) => ({ r, score: relevance(r, query) })).filter((x) => x.score > 0);
        const hits = scored.sort((a, b) => b.score - a.score || b.r.rating - a.r.rating).map((x) => x.r);
        const list = (hits.length ? hits : RESTAURANTS).map(restaurantSummary);
        return reply(
          { restaurants: list, dishes: [], total: list.length, totalRestaurants: list.length, query, hasMore: false, nextOffset: list.length },
          `${list.length} restaurants for "${query}"`,
        );
      },
    );

    mcp.registerTool(
      "get_restaurant_menu",
      {
        description: "Browse a restaurant's menu by category",
        inputSchema: { restaurantId: z.string(), page: z.number().optional(), pageSize: z.number().optional(), ...location },
      },
      async ({ restaurantId, page = 1, pageSize = 5 }) => {
        const r = RESTAURANTS.find((x) => x.id === restaurantId);
        if (!r) return fail("Restaurant not found");
        const cats = menuCategories(r);
        const size = Math.min(8, pageSize);
        const slice = cats.slice((page - 1) * size, page * size);
        return reply(
          {
            restaurant: {
              id: r.id,
              name: r.name,
              city: "Pune",
              areaName: r.area,
              cuisines: r.cuisine.split(",").map((c) => c.trim()),
              avgRating: r.rating,
              totalRatingsString: `${r.ratingCount} ratings`,
              costForTwoMessage: `₹${r.costForTwo} for two`,
              isOpen: true,
              deliveryTime: r.etaMins,
              slaString: `${r.etaMins - 5}-${r.etaMins} MINS`,
            },
            categories: slice.map((c) => ({ ...c, totalItems: c.items.length, hasMoreItems: false })),
            totalCategories: cats.length,
            page,
            pageSize: size,
            hasMore: page * size < cats.length,
          },
          `${r.name}: ${slice.length} categories`,
        );
      },
    );

    mcp.registerTool(
      "update_food_cart",
      {
        description: "Replace the cart for one restaurant",
        inputSchema: {
          restaurantId: z.string(),
          cartItems: z.array(z.object({ menu_item_id: z.string(), quantity: z.number() }).passthrough()),
          restaurantName: z.string().optional(),
          cutleryOptIn: z.boolean().optional(),
          ...location,
        },
      },
      async ({ restaurantId, cartItems }) => {
        const r = RESTAURANTS.find((x) => x.id === restaurantId);
        if (!r) return fail("Restaurant not found");
        try {
          const priced = priceCart(r, cartItems);
          state.cart = { restaurantId, items: cartItems };
          return reply({ cart_id: `cart-${restaurantId}`, restaurant: { id: r.id, name: r.name }, ...priced }, `Cart updated at ${r.name}`);
        } catch (e) {
          return fail(String(e));
        }
      },
    );

    mcp.registerTool("get_food_cart", { description: "Current food cart", inputSchema: { ...location } }, async () => {
      if (!state.cart) return reply({ items: [], item_count: 0 }, "Cart is empty");
      const r = RESTAURANTS.find((x) => x.id === state.cart!.restaurantId)!;
      return reply({ cart_id: `cart-${r.id}`, restaurant: { id: r.id, name: r.name }, ...priceCart(r, state.cart.items) }, `Cart at ${r.name}`);
    });

    mcp.registerTool("flush_food_cart", { description: "Empty the food cart", inputSchema: {} }, async () => {
      state.cart = null;
      return reply({ success: true }, "Cart emptied");
    });

    mcp.registerTool(
      "place_food_order",
      {
        description: "Place the current cart as an order (stub: fake order, no payment)",
        inputSchema: { addressId: z.string(), paymentMethod: z.string().optional(), noteToRestaurant: z.string().optional() },
      },
      async () => {
        if (!state.cart) return fail("Cart is empty");
        const r = RESTAURANTS.find((x) => x.id === state.cart!.restaurantId)!;
        const { pricing } = priceCart(r, state.cart.items);
        const order: Order = { orderId: newOrderId("F"), domain: "food", restaurantName: r.name, to_pay: pricing.to_pay, placedAt: Date.now() };
        state.orders.push(order);
        state.cart = null;
        return reply({ orderId: order.orderId, status: "CONFIRMED", normalizedStatus: "success", to_pay: pricing.to_pay }, `Order ${order.orderId} placed`);
      },
    );

    mcp.registerTool("track_food_order", { description: "Track food orders", inputSchema: { orderId: z.string().optional() } }, async ({ orderId }) => {
      const known = state.orders.filter((o) => o.domain === "food" && (!orderId || o.orderId === orderId));
      const rebuilt = orderId && known.length === 0 ? orderFromId(orderId) : null;
      const list = rebuilt ? [rebuilt] : known;
      return reply({ orders: list.map(trackStatus) }, `${list.length} active orders`);
    });
  }

  if (server === "im") {
    mcp.registerTool(
      "search_products",
      { description: "Search Instamart products", inputSchema: { query: z.string(), offset: z.number().optional(), ...location } },
      async ({ query }) => {
        const q = query.toLowerCase();
        const words = q.split(/\s+/).filter((w) => w.length > 2 && !/^(litre|liter|pack|drink|drinks|beverages?)$/.test(w));
        const wantsDrinks = /\b(drinks?|beverages?|cold drinks?)\b/.test(q);
        const hits = matchProducts(INSTAMART_CATALOG, words, wantsDrinks);
        return reply(
          {
            query,
            nextOffset: hits.length,
            products: hits.map((p) => ({
              displayName: p.name,
              brand: "Stub Basics",
              productId: p.id,
              parentProductId: p.id,
              inStock: true,
              isAvail: true,
              variations: [
                {
                  spinId: `${p.id}-spin`,
                  skuId: `${p.id}-sku`,
                  quantityDescription: p.qtyDesc ?? `${p.unitsPerPack} Pieces`,
                  price: { mrp: Math.round(p.price * 1.25), offerPrice: p.price },
                  isInStockAndAvailable: true,
                },
              ],
            })),
          },
          `${hits.length} products for "${query}"`,
        );
      },
    );

    mcp.registerTool(
      "update_cart",
      {
        description: "Set the Instamart cart to exactly these items",
        inputSchema: { items: z.array(z.object({ spinId: z.string(), quantity: z.number() }).passthrough()), ...location },
      },
      async ({ items }) => {
        state.imCart = items.map((i) => ({ spinId: i.spinId, quantity: i.quantity }));
        const lines = state.imCart.map((c) => {
          const p = INSTAMART_CATALOG.find((s) => `${s.id}-spin` === c.spinId || s.id === c.spinId);
          return { spinId: c.spinId, name: p?.name ?? c.spinId, quantity: c.quantity, total: (p?.price ?? 0) * c.quantity };
        });
        const item_total = lines.reduce((s, l) => s + l.total, 0);
        return reply({ items: lines, pricing: { item_total, handling_fee: 15, delivery_fee: 0, to_pay: item_total + 15 }, removedOutOfStockItems: [], reducedQuantityItems: [] }, "Cart updated");
      },
    );

    mcp.registerTool(
      "checkout",
      { description: "Place the Instamart cart (stub: fake order, no payment)", inputSchema: { addressId: z.string(), paymentMethod: z.string().optional() } },
      async () => {
        if (!state.imCart.length) return fail("Cart is empty");
        const to_pay = state.imCart.reduce((s, c) => s + (INSTAMART_CATALOG.find((p) => `${p.id}-spin` === c.spinId || p.id === c.spinId)?.price ?? 0) * c.quantity, 0) + 15;
        const order: Order = { orderId: newOrderId("IM"), domain: "im", restaurantName: "Instamart", to_pay, placedAt: Date.now() };
        state.orders.push(order);
        state.imCart = [];
        return reply({ orderId: order.orderId, status: "PLACED", to_pay }, `Instamart order ${order.orderId} placed`);
      },
    );

    mcp.registerTool(
      "track_order",
      { description: "Track an Instamart order", inputSchema: { orderId: z.string(), lat: z.number().optional(), lng: z.number().optional() } },
      async ({ orderId }) => {
        const o = state.orders.find((x) => x.orderId === orderId) ?? orderFromId(orderId);
        if (!o) return fail("Order not found");
        const t = trackStatus(o);
        return reply({ status: t.orderStatus, eta: t.etaText, progressPercentage: t.progressPercentage }, t.orderStatus);
      },
    );
  }

  return mcp;
}
