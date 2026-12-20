import { NextResponse } from "next/server";
import { parseIntakeText } from "@/lib/menu/ai";
import { answeredBy, applyAnswer, applyDishes, askDishes, mergePrefs, nextQuestion, type IntakeState } from "@/lib/menu/intake";
import { loadCatalog } from "@/lib/menu/server";
import { dishWords, LIST_COURSES } from "@/lib/menu/shortlist";
import { findDish } from "@/lib/menu/solver";
import type { Course, EventInput } from "@/lib/types";

export const maxDuration = 60;

/** A typed answer in the intake chat: Gemini reads it into preferences. */
export async function POST(req: Request) {
  const { event, state, text } = (await req.json()) as { event: EventInput; state: IntakeState; text: string };
  if (!text?.trim()) return NextResponse.json({ error: "Empty answer" }, { status: 400 });
  const { catalog, data } = await loadCatalog();
  const q = nextQuestion(state, event, catalog);
  if (!q) return NextResponse.json({ state, reply: "I have everything I need.", understood: true });

  const ai = await parseIntakeText(event, state.prefs, q, text.trim().slice(0, 500));
  // Without the AI, look for dish names ourselves.
  if (ai.source === "rules" && !ai.chips?.length) {
    const words = dishWords(text, data.restaurants);
    if (words.length) {
      ai.patch.mustHave = words;
      if (!ai.understood) ai.reply = "Got it.";
      ai.understood = true;
    }
  }
  // Dishes they named: which course serves each one nearby?
  const asks: { word: string; course: Course }[] = [];
  const missing: string[] = [];
  for (const w of ai.patch.mustHave ?? []) {
    const word = [w, w.replace(/s$/, "")].find((x) => findDish(x, data));
    const dish = word ? findDish(word, data, ai.patch.courses ?? state.prefs.courses) : null;
    if (!word || !dish) missing.push(w);
    else if (LIST_COURSES.includes(dish.course)) asks.push({ word, course: dish.course });
  }
  if (ai.patch.mustHave) ai.patch.mustHave = ai.patch.mustHave.filter((w) => !missing.includes(w));
  if (missing.length) {
    const none = `I couldn't find ${missing.join(" or ")} near the venue.`;
    ai.reply = asks.length ? `${none} Here's the rest.` : `${none} Try another dish, or pick from what's here.`;
  }

  let next: IntakeState;
  if (ai.chips?.length) next = applyAnswer(state, q.id, ai.chips);
  else {
    const prefs = mergePrefs(state.prefs, ai.patch);
    const answered = [...state.answered, ...answeredBy(ai.patch), ...(ai.understood && !q.dishes ? [q.id] : [])];
    // A spread typed in words answers the course question too.
    if (ai.patch.courses?.length) answered.push("courses");
    next = { prefs, answered: [...new Set(answered)] };
    if (asks.length) next = askDishes(next, asks);
    else if (q.dishes && /\b(you (choose|pick|decide)|up to you|anything|whatever|surprise)\b/i.test(text)) next = applyDishes(next, q.dishes, [], []);
  }
  return NextResponse.json({ state: next, reply: ai.reply, understood: ai.understood, source: ai.source });
}
