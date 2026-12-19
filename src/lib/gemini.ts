import { isSideName, MEAL_RE } from "./swiggy/side-words";
import type { Restaurant } from "./types";

export interface MenuReview {
  source: "gemini" | "rules";
  /** Item ids the model thinks are Jain-suitable but the menu doesn't tag */
  jainInferred: string[];
  /** Items removed because of the organiser's allergy note */
  excluded: { id: string; name: string; reason: string }[];
  /** Items that are not a meal on their own (snacks, desserts, drinks, sides) */
  sides: string[];
}

const JAIN_HINT = /\bjain\b|no onion|without onion|no garlic|without garlic/i;

function rulesReview(restaurants: Restaurant[]): MenuReview {
  const jainInferred = restaurants.flatMap((r) =>
    r.menu.filter((i) => i.isVeg && i.jain === "no" && JAIN_HINT.test(`${i.name} ${i.description}`)).map((i) => i.id),
  );
  const sides = restaurants.flatMap((r) => r.menu.filter((i) => isSideName(i.name)).map((i) => i.id));
  return { source: "rules", jainInferred, excluded: [], sides };
}

/**
 * Ask Gemini to (1) spot Jain-suitable items the menu doesn't tag and
 * (2) remove items that clash with the allergy note. Falls back to
 * keyword rules if the key is missing or the call fails.
 */
const cache = new Map<string, MenuReview>();

/** Reviews depend only on the menus and the note, so budget and headcount
 * edits reuse them: faster re-plans and fewer free-tier calls. */
export async function reviewMenus(restaurants: Restaurant[], note: string): Promise<MenuReview> {
  const cacheKey = note.trim().toLowerCase() + "|" + restaurants.flatMap((r) => r.menu.map((i) => i.id)).join(",");
  const hit = cache.get(cacheKey);
  if (hit) return hit;
  const review = await callGemini(restaurants, note);
  if (review.source === "gemini") cache.set(cacheKey, review);
  return review;
}

async function callGemini(restaurants: Restaurant[], note: string): Promise<MenuReview> {
  const key = process.env.GEMINI_API_KEY;
  const model = process.env.GEMINI_MODEL || "gemini-2.5-flash";
  if (!key) return rulesReview(restaurants);

  const items = restaurants.flatMap((r) =>
    r.menu.map((i) => ({
      id: i.id,
      restaurant: r.name,
      name: i.name,
      description: i.description,
      veg: i.isVeg,
      jainTag: i.jain === "tagged",
    })),
  );

  const prompt = `You review a restaurant menu for a college club event in India.

Task 1. List ids of veg items that are NOT jainTag but whose name or description explicitly says they are Jain, or made without onion and garlic. Do not guess from the dish type alone. Jain food also excludes potato and other root vegetables; still list such items, since the organiser confirms each one.

Task 2. The organiser's dietary note is: "${note.replace(/"/g, "'") || "none"}".
List every item that likely contains an ingredient the note says to avoid, with a short reason. If the note is empty or names no ingredient, return an empty list.

Task 3. List ids of items that are NOT a filling meal for one person on their own: snacks (e.g. dhokla, samosa), desserts, sweets, drinks, sides, breads, add-ons. Thalis, rice dishes, biryani, rolls, sandwiches, pav bhaji, noodles and combos are meals.

Menu items (JSON):
${JSON.stringify(items)}`;

  for (let attempt = 0; attempt < 3; attempt++) {
  try {
    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(key)}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: AbortSignal.timeout(20000),
        body: JSON.stringify({
          contents: [{ role: "user", parts: [{ text: prompt }] }],
          generationConfig: {
            temperature: 0,
            responseMimeType: "application/json",
            responseSchema: {
              type: "OBJECT",
              properties: {
                jainInferred: { type: "ARRAY", items: { type: "STRING" } },
                sides: { type: "ARRAY", items: { type: "STRING" } },
                excluded: {
                  type: "ARRAY",
                  items: {
                    type: "OBJECT",
                    properties: { id: { type: "STRING" }, reason: { type: "STRING" } },
                    required: ["id", "reason"],
                  },
                },
              },
              required: ["jainInferred", "excluded", "sides"],
            },
            thinkingConfig: { thinkingBudget: 0 },
          },
        }),
      },
    );
    if ((res.status === 503 || res.status === 429) && attempt < 2) {
      await new Promise((r) => setTimeout(r, 700 * (attempt + 1)));
      continue;
    }
    if (!res.ok) {
      // Gemini's error message, never the request URL (it carries the key)
      const detail = await res.text().then((t) => (JSON.parse(t)?.error?.message as string) ?? "").catch(() => "");
      throw new Error(`Gemini ${res.status}${detail ? `: ${detail.slice(0, 200)}` : ""}`);
    }
    const data = await res.json();
    const text: string = data?.candidates?.[0]?.content?.parts?.find((p: { text?: string }) => p.text)?.text ?? "";
    const parsed = JSON.parse(text) as { jainInferred: string[]; excluded: { id: string; reason: string }[]; sides?: string[] };
    const byId = new Map(items.map((i) => [i.id, i]));
    return {
      source: "gemini",
      jainInferred: parsed.jainInferred.filter((id) => byId.get(id)?.veg && !byId.get(id)?.jainTag),
      excluded: parsed.excluded
        .filter((e) => byId.has(e.id))
        .map((e) => ({ id: e.id, name: byId.get(e.id)!.name, reason: e.reason })),
      sides: (parsed.sides ?? []).filter((id) => byId.has(id)),
    };
  } catch (err) {
    console.warn("Gemini review failed, using rules:", err);
    return rulesReview(restaurants);
  }
  }
  return rulesReview(restaurants);
}

/** Apply a review to the menus before planning. */
export function applyReview(restaurants: Restaurant[], review: MenuReview): Restaurant[] {
  const inferred = new Set(review.jainInferred);
  const excluded = new Set(review.excluded.map((e) => e.id));
  const sides = new Set(review.sides);
  return restaurants.map((r) => ({
    ...r,
    menu: r.menu
      .filter((i) => !excluded.has(i.id))
      .map((i) => ({
        ...i,
        jain: i.jain === "no" && inferred.has(i.id) ? ("inferred" as const) : i.jain,
        kind: MEAL_RE.test(i.name) ? ("main" as const) : sides.has(i.id) || isSideName(i.name) ? ("side" as const) : i.kind,
      })),
  }));
}
