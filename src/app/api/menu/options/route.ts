import { NextResponse } from "next/server";
import { loadMenuData } from "@/lib/menu/server";
import { courseOptions } from "@/lib/menu/solver";
import type { EventInput, MenuSpec } from "@/lib/types";

export const maxDuration = 60;

/** Alternatives for one course, each with its exact effect on the total. */
export async function POST(req: Request) {
  const { event, spec, courseId } = (await req.json()) as { event: EventInput; spec: MenuSpec; courseId: string };
  const loaded = await loadMenuData(spec.note, spec.avoid);
  return NextResponse.json({ options: courseOptions(event, spec, loaded.data, courseId) });
}
