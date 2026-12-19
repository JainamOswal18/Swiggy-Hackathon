import { NextResponse } from "next/server";
import { callTool } from "@/lib/swiggy/mcp";
import { getEvent } from "@/lib/store";

export const dynamic = "force-dynamic";

/** Order status for an event's orders (poll no faster than every 10 s, per Swiggy's docs). */
export async function GET(req: Request) {
  const id = new URL(req.url).searchParams.get("event");
  const ev = id ? await getEvent(id) : null;
  if (!ev) return NextResponse.json({ error: "Unknown event" }, { status: 404 });
  type FoodTrack = { orders: { orderId: string; orderStatus: string; etaText: string; progressPercentage: number }[] };
  const statuses = await Promise.all(
    ev.orders.map(async (o) => {
      if (o.domain === "food") {
        const food = await callTool<FoodTrack>("food", "track_food_order", { orderId: o.orderId }).catch(() => ({ orders: [] }) as FoodTrack);
        const t = food.orders.find((x) => x.orderId === o.orderId);
        return { orderId: o.orderId, status: t?.orderStatus ?? "UNKNOWN", eta: t?.etaText ?? "", progress: t?.progressPercentage ?? 0 };
      }
      const t = await callTool<{ status: string; eta: string; progressPercentage: number }>("im", "track_order", { orderId: o.orderId }).catch(
        () => null,
      );
      return { orderId: o.orderId, status: t?.status ?? "UNKNOWN", eta: t?.eta ?? "", progress: t?.progressPercentage ?? 0 };
    }),
  );
  return NextResponse.json({ statuses });
}
