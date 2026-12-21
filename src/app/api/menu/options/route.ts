import { NextResponse } from "next/server";
import { loadMenuData } from "@/lib/menu/server";
import { courseOptions } from "@/lib/menu/solver";
import { CUISINES, type Cuisine, type EventInput, type MenuSpec } from "@/lib/types";

export const maxDuration = 60;

/** Alternatives for one course, each with its exact effect on the total. */
export async function POST(req: Request) {
  const { event, spec, courseId, cuisine } = (await req.json()) as { event: EventInput; spec: MenuSpec; courseId: string; cuisine?: string };
  const loaded = await loadMenuData(spec.note, spec.avoid, event.diet.jain > 0);
  return NextResponse.json({ options: courseOptions(event, spec, loaded.data, courseId, (CUISINES as string[]).includes(cuisine ?? "") ? (cuisine as Cuisine) : undefined) });
}
