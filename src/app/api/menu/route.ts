import { NextResponse } from "next/server";
import { diff, loadMenuData, runOps, solve, sourceInfo } from "@/lib/menu/server";
import { specFromPrefs } from "@/lib/menu/solver";
import type { EventInput, MenuOp, MenuPrefs, MenuSpec } from "@/lib/types";

export const maxDuration = 60;

/**
 * Build or edit the menu. Send prefs (first draft) or spec (current menu),
 * plus any edits. Returns the priced menu, checked against the budget.
 */
export async function POST(req: Request) {
  const body = (await req.json()) as { event: EventInput; prefs?: MenuPrefs; spec?: MenuSpec; ops?: MenuOp[] };
  const headcount = body.event.diet.jain + body.event.diet.veg + body.event.diet.nonveg;
  if (headcount <= 0 || body.event.budgetPerHead <= 0) return NextResponse.json({ error: "Headcount and budget must be above zero." }, { status: 400 });
  if (!body.spec && !body.prefs) return NextResponse.json({ error: "Send prefs or spec." }, { status: 400 });

  const note = body.spec?.note ?? body.prefs?.note ?? "";
  const avoid = body.spec?.avoid ?? body.prefs?.avoid ?? [];
  const loaded = await loadMenuData(note, avoid, body.event.diet.jain > 0);
  const spec0 = body.spec ?? specFromPrefs(body.prefs!, loaded.data, body.event.diet);
  try {
    const before = body.ops?.length ? solve(body.event, spec0, loaded.data) : null;
    const { event, spec } = runOps(body.event, spec0, body.ops ?? [], loaded.data);
    const result = solve(event, spec, loaded.data);
    return NextResponse.json({
      result,
      event,
      changes: before ? diff(before.plan, result.plan) : [],
      review: { source: loaded.review.source, excluded: loaded.review.excluded, inferred: loaded.review.jainInferred.length },
      ...sourceInfo(loaded),
    });
  } catch (err) {
    return NextResponse.json({ error: String(err instanceof Error ? err.message : err) }, { status: 422 });
  }
}
