import { NextResponse } from "next/server";
import { loadMenuData } from "@/lib/menu/server";
import { guestGaps, LIST_COURSES, picksOver, shortlist } from "@/lib/menu/shortlist";
import type { Course, DishPick, EventInput, MenuPrefs } from "@/lib/types";

export const maxDuration = 60;

/**
 * Dishes to pick from in the chat, within the per-head budget. With `check`,
 * says which guests those dishes leave out, and by how much they go over budget.
 */
export async function POST(req: Request) {
  const { event, prefs, course, check } = (await req.json()) as { event: EventInput; prefs: MenuPrefs; course: Course; check?: DishPick[] };
  if (!LIST_COURSES.includes(course)) return NextResponse.json({ error: "Unknown course" }, { status: 400 });
  const { data } = await loadMenuData(prefs.note, prefs.avoid, event.diet.jain > 0);
  if (check) return NextResponse.json({ gaps: guestGaps(event, prefs, course, check, data), over: picksOver(event, prefs, course, check, data) });
  return NextResponse.json(shortlist(event, prefs, course, data));
}
