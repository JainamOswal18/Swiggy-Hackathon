import { NextResponse } from "next/server";
import { applyReview, reviewMenus } from "@/lib/gemini";
import { buildPlans } from "@/lib/planner";
import { loadSwiggyData } from "@/lib/swiggy";
import type { EventInput } from "@/lib/types";

export const maxDuration = 60;

export async function POST(req: Request) {
  const event = (await req.json()) as EventInput;
  const headcount = event.diet.jain + event.diet.veg + event.diet.nonveg;
  if (headcount <= 0 || event.budgetPerHead <= 0) {
    return NextResponse.json({ error: "Headcount and budget must be above zero." }, { status: 400 });
  }

  const data = await loadSwiggyData();
  const review = await reviewMenus(data.restaurants, event.note ?? "");
  const result = buildPlans(event, applyReview(data.restaurants, review), data.supplies);

  return NextResponse.json({
    result,
    review,
    dataSource: data.source,
    dataError: data.error,
    restaurantsSearched: data.restaurants.length,
  });
}
