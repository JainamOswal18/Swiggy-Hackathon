import { NextResponse } from "next/server";
import { isStub, swiggyBase } from "@/lib/swiggy/config";
import { callTool } from "@/lib/swiggy/mcp";
import { saveEvent, type PlacedOrder } from "@/lib/store";
import type { EventInput, Plan } from "@/lib/types";
import { instamartLabel } from "@/lib/planner";

export const maxDuration = 60;

/**
 * F4: turns the chosen plan into one order per restaurant plus one
 * Instamart order, through the Swiggy MCP tools. Only runs against the
 * local stand-in or Swiggy staging (no real orders); production is refused
 * in config.
 */
export async function POST(req: Request) {
  const { event, plan, useCredit } = (await req.json()) as { event: EventInput; plan: Plan; useCredit: boolean };
  if (!isStub() && !new URL(swiggyBase()).hostname.includes("staging")) {
    return NextResponse.json({ error: "Ordering is only enabled on the sandbox." }, { status: 403 });
  }
  try {
    const addr = await callTool<{ addresses?: { id: string }[] }>("food", "get_addresses", {});
    const addressId = addr.addresses?.[0]?.id;
    if (!addressId) throw new Error("No saved address");

    const orders: PlacedOrder[] = [];
    for (const o of plan.orders) {
      // One restaurant per cart: set the cart, then place it.
      await callTool("food", "update_food_cart", {
        restaurantId: o.restaurantId,
        restaurantName: o.restaurantName,
        addressId,
        cutleryOptIn: false,
        cartItems: o.lines.map((l) => ({ menu_item_id: l.itemId, quantity: l.qty })),
      });
      const placed = await callTool<{ orderId: string }>("food", "place_food_order", {
        addressId,
        paymentMethod: "Cash",
        noteToRestaurant: `${event.clubName}: ${event.name}. Deliver by ${event.time}.`,
      });
      orders.push({ orderId: placed.orderId, domain: "food", name: o.restaurantName, total: o.total });
    }
    if (plan.supplies) {
      await callTool("im", "update_cart", {
        addressId,
        items: plan.supplies.lines.map((l) => ({ spinId: l.productId, quantity: l.qty })),
      });
      const placed = await callTool<{ orderId: string }>("im", "checkout", { addressId, paymentMethod: "Cash" });
      orders.push({ orderId: placed.orderId, domain: "im", name: instamartLabel(plan), total: plan.supplies.total });
    }
    const saved = await saveEvent(event, plan, orders, useCredit);
    return NextResponse.json({ event: saved });
  } catch (err) {
    return NextResponse.json({ error: String(err) }, { status: 502 });
  }
}
