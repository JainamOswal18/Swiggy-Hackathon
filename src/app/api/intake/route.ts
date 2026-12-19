import { NextResponse } from "next/server";
import { parseIntakeText } from "@/lib/menu/ai";
import { answeredBy, applyAnswer, mergePrefs, nextQuestion, type IntakeState } from "@/lib/menu/intake";
import { loadCatalog } from "@/lib/menu/server";
import type { EventInput } from "@/lib/types";

export const maxDuration = 60;

/** A typed answer in the intake chat: Gemini reads it into preferences. */
export async function POST(req: Request) {
  const { event, state, text } = (await req.json()) as { event: EventInput; state: IntakeState; text: string };
  if (!text?.trim()) return NextResponse.json({ error: "Empty answer" }, { status: 400 });
  const { catalog } = await loadCatalog();
  const q = nextQuestion(state, event, catalog);
  if (!q) return NextResponse.json({ state, reply: "I have everything I need.", understood: true });

  const ai = await parseIntakeText(event, state.prefs, q, text.trim().slice(0, 500));
  let next: IntakeState;
  if (ai.chips?.length) next = applyAnswer(state, q.id, ai.chips);
  else {
    const prefs = mergePrefs(state.prefs, ai.patch);
    const answered = [...state.answered, ...answeredBy(ai.patch), ...(ai.understood ? [q.id] : [])];
    // A spread typed in words answers the course question too.
    if (ai.patch.courses?.length) answered.push("courses");
    next = { prefs, answered: [...new Set(answered)] };
  }
  return NextResponse.json({ state: next, reply: ai.reply, understood: ai.understood, source: ai.source });
}
