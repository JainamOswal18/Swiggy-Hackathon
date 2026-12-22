import { NextResponse } from "next/server";
import { chatEdit } from "@/lib/menu/ai";
import { diff, loadMenuData, runOps, solve } from "@/lib/menu/server";
import { applyEdit, courseOptions, nameHas, resolveCheaper } from "@/lib/menu/solver";
import type { EventInput, MenuSpec, Suggestion } from "@/lib/types";

export const maxDuration = 60;

const inr = (n: number) => "₹" + Math.round(n).toLocaleString("en-IN");

/** "Ask Swiggy": a message becomes checked menu edits; totals come from code. */
export async function POST(req: Request) {
  const { event, spec, message, history } = (await req.json()) as {
    event: EventInput;
    spec: MenuSpec;
    message: string;
    history?: { role: "user" | "assistant"; text: string }[];
  };
  if (!message?.trim()) return NextResponse.json({ error: "Empty message" }, { status: 400 });
  const loaded = await loadMenuData(spec.note, spec.avoid, event.diet.jain > 0);
  const before = solve(event, spec, loaded.data);
  const options = Object.fromEntries((before.plan.courses ?? []).map((c) => [c.id, courseOptions(event, spec, loaded.data, c.id).slice(0, 10)]));
  const ai = await chatEdit(event, before, options, loaded.data.restaurants, message.trim().slice(0, 500), history ?? []);

  // New avoid words change the menu review (allergens), so reload with them.
  let { event: ev2, spec: spec2 } = runOps(event, spec, ai.ops, loaded.data);
  // "Save ₹800": if the edits fall short of the amount asked for, keep cutting.
  const asked = /\b(save|cut|reduce|lower|less|cheaper|trim)\b/i.test(message) ? Number(message.replace(/,/g, "").match(/(\d{2,6})/)?.[1]) : NaN;
  if (Number.isFinite(asked) && asked > 0) {
    const saved = before.plan.total - solve(ev2, spec2, loaded.data).plan.total;
    if (saved < asked) {
      const more = runOps(ev2, spec2, [{ op: "cheaper", amount: asked - saved }], loaded.data);
      ev2 = more.event;
      spec2 = more.spec;
      ai.ops.push({ op: "cheaper", amount: asked - saved });
    }
  }
  const reloaded = spec2.avoid.length !== spec.avoid.length ? await loadMenuData(spec2.note, spec2.avoid, ev2.diet.jain > 0) : loaded;
  const after = solve(ev2, spec2, reloaded.data);
  const changes = diff(before.plan, after.plan);
  // Not enough saved without touching the organiser's own dishes: ask before replacing any.
  let ask: Suggestion | undefined;
  const cut = ai.ops.find((o) => o.op === "cheaper");
  if (cut?.op === "cheaper" && spec2.courses.some((c) => c.chosen)) {
    const saved = before.plan.total - after.plan.total;
    const want = Number.isFinite(asked) && asked > 0 ? asked : (cut.amount ?? Math.max(1, before.over));
    if (saved < want) {
      const more = resolveCheaper(ev2, spec2, reloaded.data, want - saved, cut.courseId);
      const replaced = solve(ev2, more.ops.reduce((s, o) => applyEdit(ev2, s, o, reloaded.data), spec2), reloaded.data);
      const saves = after.plan.total - replaced.plan.total;
      if (more.ops.length && saves > 0) {
        ask = { label: more.ops.length > 1 ? `Yes, make ${more.ops.length} changes` : "Yes, change it", saves, ops: more.ops, details: more.labels };
        ai.reply = `${changes.length ? "I've changed the dishes you left to Swiggy. Saving more" : "Saving that"} means replacing something you picked. Is this OK?`;
      } else if (!changes.length) ai.reply = "I couldn't find a cheaper option without dropping a course.";
    }
  }
  // Never claim a dish that didn't make it: say what was added instead.
  for (const o of ai.ops) {
    if (o.op !== "add_course" || !o.keyword) continue;
    const added = (after.plan.courses ?? []).filter((c) => c.course === o.course).flatMap((c) => c.lines.map((l) => l.name));
    if (added.length && !added.some((n) => nameHas(n, o.keyword))) {
      ai.reply = `No restaurant near the venue has ${o.keyword}, so I added ${added.join(" and ")} instead.`;
    }
  }
  const delta = after.plan.total - before.plan.total;
  const money = ai.ops.length
    ? `Total ${inr(after.plan.total)}${delta ? ` (${delta > 0 ? "+" : "−"}${inr(Math.abs(delta))})` : ""}, ${
        after.over > 0 ? `${inr(after.over)} over budget` : `${inr(after.plan.budget - after.plan.total)} left`
      }.`
    : "";
  const tip = !ask && ai.ops.length && after.over > 0 && after.suggestions[0] ? ` To fit, try “${after.suggestions[0].label}” (−${inr(after.suggestions[0].saves)}).` : "";
  return NextResponse.json({ reply: ai.reply, money: money + tip, changes, result: after, event: ev2, source: ai.source, applied: ai.ops.length, ask });
}
