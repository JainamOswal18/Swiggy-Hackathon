import "server-only";
import { COURSES, CUISINES, type Course, type Cuisine, type Restaurant } from "./types";

/* ---------- shared Gemini call ---------- */

/**
 * One Gemini call that must return JSON matching `schema`. On a 429 (rate
 * limit) or a rejected key it moves to the fallback key; 503s are retried.
 * Returns null when there is no key or every attempt fails, so every caller
 * has a non-AI fallback.
 */
export async function geminiJSON<T>(prompt: string, schema: object, opts: { timeoutMs?: number; tag?: string } = {}): Promise<T | null> {
  const keys = [process.env.GEMINI_API_KEY, process.env.GEMINI_API_KEY_FALLBACK].filter((k): k is string => Boolean(k?.trim()));
  const model = process.env.GEMINI_MODEL || "gemini-2.5-flash";
  if (!keys.length) return null;
  const body = JSON.stringify({
    contents: [{ role: "user", parts: [{ text: prompt }] }],
    generationConfig: {
      temperature: 0,
      responseMimeType: "application/json",
      responseSchema: schema,
      thinkingConfig: { thinkingBudget: 0 },
    },
  });
  let k = 0;
  for (let attempt = 0; attempt < 4 && k < keys.length; attempt++) {
    try {
      const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
        method: "POST",
        // The key goes in a header, never the URL, so it can't end up in logs.
        headers: { "Content-Type": "application/json", "x-goog-api-key": keys[k] },
        signal: AbortSignal.timeout(opts.timeoutMs ?? 20000),
        body,
      });
      if (!res.ok) {
        const detail = await res.text().then((t) => (JSON.parse(t)?.error?.message as string) ?? "").catch(() => "");
        const keyProblem = res.status === 429 || res.status === 401 || res.status === 403 || (res.status === 400 && /api key/i.test(detail));
        if (keyProblem && k + 1 < keys.length) {
          console.warn(`Gemini ${opts.tag ?? "call"}: ${res.status} on key ${k + 1}, trying the fallback key`);
          k++;
          continue;
        }
        if ((res.status === 503 || res.status === 429) && attempt < 3) {
          await new Promise((r) => setTimeout(r, 700 * (attempt + 1)));
          continue;
        }
        throw new Error(`Gemini ${res.status}${detail ? `: ${detail.slice(0, 200)}` : ""}`);
      }
      const data = await res.json();
      const text: string = data?.candidates?.[0]?.content?.parts?.find((p: { text?: string }) => p.text)?.text ?? "";
      return JSON.parse(text) as T;
    } catch (err) {
      console.warn(`Gemini ${opts.tag ?? "call"} failed:`, err instanceof Error ? err.message : err);
      return null;
    }
  }
  return null;
}

/* ---------- menu review ---------- */

export interface MenuReview {
  source: "gemini" | "rules";
  /** Item ids the model thinks are Jain-suitable but the menu doesn't tag */
  jainInferred: string[];
  /** Items removed because of the organiser's note */
  excluded: { id: string; name: string; reason: string }[];
  /** Course and cuisine for dishes the parser had to guess */
  fixes: { id: string; course: Course; cuisine: Cuisine }[];
}

const JAIN_HINT = /\bjain\b|no onion|without onion|no garlic|without garlic/i;
const NEGATED = /\b(?:no|without)\s+(?:onion|garlic)(?:\s*(?:,|and|or|&|\/)\s*(?:onion|garlic))?/gi;
const ROOT = /\b(?:potato(?:es)?|aloo|onions?|garlic|carrots?|beetroot|radish|mooli|ginger|yam|sweet potato)\b/i;

/** Mentions a root vegetable (Jain food excludes them), ignoring "no onion, no garlic". */
export function hasRootVeg(text: string): boolean {
  return ROOT.test(text.replace(NEGATED, " "));
}

function rulesReview(restaurants: Restaurant[]): MenuReview {
  const jainInferred = restaurants.flatMap((r) =>
    r.menu
      .filter((i) => i.isVeg && i.jain === "no" && JAIN_HINT.test(`${i.name} ${i.description}`) && !hasRootVeg(`${i.name} ${i.description}`))
      .map((i) => i.id),
  );
  return { source: "rules", jainInferred, excluded: [], fixes: [] };
}

/** Reviews depend only on the menus and the note, so budget and menu edits reuse them. */
const cache = new Map<string, MenuReview>();

/**
 * Gemini reads the menus: (1) Jain-suitable dishes the menu doesn't tag,
 * (2) dishes that clash with the organiser's note, (3) course and cuisine
 * for dishes the parser couldn't place. Keyword rules if Gemini is down.
 */
export async function reviewMenus(restaurants: Restaurant[], note: string, jainGuests = true): Promise<MenuReview> {
  const cacheKey = `${jainGuests ? "jain" : "-"}|${note.trim().toLowerCase()}|${restaurants.flatMap((r) => r.menu.map((i) => i.id)).join(",")}`;
  const hit = cache.get(cacheKey);
  if (hit) return hit;

  // Send only what this event needs: every dish for a note, else untagged veg dishes when there are Jain guests.
  const hasNote = note.trim() !== "";
  const items = restaurants.flatMap((r) =>
    r.menu
      .filter((i) => hasNote || (jainGuests && i.isVeg && i.jain !== "tagged"))
      .map((i) => ({ id: i.id, restaurant: r.name, name: i.name, description: i.description, veg: i.isVeg, jainTag: i.jain === "tagged" })),
  );
  const guessed = restaurants.flatMap((r) => r.menu.filter((i) => i.guessed).map((i) => ({ id: i.id, name: i.name, restaurantCuisine: r.cuisine })));
  if (!items.length && !guessed.length) return rulesReview(restaurants);

  const prompt = `You review restaurant menus for a college club event in India.

Task 1. List ids of veg items that are NOT jainTag but whose name or description explicitly says they are Jain, or made without onion and garlic. Do not guess from the dish type alone. Jain food also excludes potato, onion, garlic, ginger, carrot and other root vegetables: do not list an item whose name or description mentions one (other than to say it is left out).

Task 2. The organiser's note is: "${note.replace(/"/g, "'") || "none"}".
List every item that likely contains an ingredient the note says to avoid (allergies, dislikes), with a short reason. If the note names no ingredient, return an empty list.

Task 3. For each item in GUESSED, give its course (${COURSES.join(", ")}) and cuisine (${CUISINES.join(", ")}). Snacks and small plates are "starter"; thalis, rice, noodles, rolls, sandwiches and combos are "main". Return an empty list if GUESSED is empty.

Menu items (JSON):
${JSON.stringify(items)}

GUESSED (JSON):
${JSON.stringify(guessed)}`;

  const parsed = await geminiJSON<{ jainInferred: string[]; excluded: { id: string; reason: string }[]; fixes: { id: string; course: string; cuisine: string }[] }>(
    prompt,
    {
      type: "OBJECT",
      properties: {
        jainInferred: { type: "ARRAY", items: { type: "STRING" } },
        excluded: {
          type: "ARRAY",
          items: { type: "OBJECT", properties: { id: { type: "STRING" }, reason: { type: "STRING" } }, required: ["id", "reason"] },
        },
        fixes: {
          type: "ARRAY",
          items: {
            type: "OBJECT",
            properties: { id: { type: "STRING" }, course: { type: "STRING", enum: COURSES }, cuisine: { type: "STRING", enum: CUISINES } },
            required: ["id", "course", "cuisine"],
          },
        },
      },
      required: ["jainInferred", "excluded", "fixes"],
    },
    { tag: "menu review" },
  );
  if (!parsed) return rulesReview(restaurants);

  const byId = new Map(items.map((i) => [i.id, i]));
  const guessedIds = new Set(guessed.map((g) => g.id));
  const review: MenuReview = {
    source: "gemini",
    jainInferred: parsed.jainInferred.filter((id) => {
      const i = byId.get(id);
      return i?.veg && !i.jainTag && !hasRootVeg(`${i.name} ${i.description}`);
    }),
    excluded: parsed.excluded.filter((e) => byId.has(e.id)).map((e) => ({ id: e.id, name: byId.get(e.id)!.name, reason: e.reason })),
    fixes: parsed.fixes
      .filter((f) => guessedIds.has(f.id) && (COURSES as string[]).includes(f.course) && (CUISINES as string[]).includes(f.cuisine))
      .map((f) => ({ id: f.id, course: f.course as Course, cuisine: f.cuisine as Cuisine })),
  };
  cache.set(cacheKey, review);
  return review;
}

/** Apply a review to the menus before planning. */
export function applyReview(restaurants: Restaurant[], review: MenuReview): Restaurant[] {
  const inferred = new Set(review.jainInferred);
  const excluded = new Set(review.excluded.map((e) => e.id));
  const fixes = new Map(review.fixes.map((f) => [f.id, f]));
  return restaurants.map((r) => ({
    ...r,
    menu: r.menu
      .filter((i) => !excluded.has(i.id))
      .map((i) => {
        const fix = fixes.get(i.id);
        return {
          ...i,
          jain: i.jain === "no" && inferred.has(i.id) ? ("inferred" as const) : i.jain,
          ...(fix ? { course: fix.course, cuisine: fix.cuisine, guessed: false } : {}),
        };
      }),
  }));
}
