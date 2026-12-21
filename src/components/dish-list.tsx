"use client";

import { useEffect, useRef, useState } from "react";
import { DietMark, DishPhoto, inr, StarBadge } from "@/components/ui";
import type { Shortlist } from "@/lib/menu/shortlist";
import type { Course, DietGroup, DishOption, DishPick, EventInput, GuestGap, MenuPrefs } from "@/lib/types";

const SHORT = 3;

async function post<T>(body: object): Promise<T> {
  const res = await fetch("/api/menu/shortlist", { method: "POST", body: JSON.stringify(body) });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error);
  return data;
}

const toPick = ({ course, ref, name, request }: DishPick): DishPick => ({ course, ref, name, request });

/**
 * Real dishes to tick in the chat, within the per-head budget. Before they
 * are added, checks that every guest group has something to eat.
 */
export function DishList({
  ev,
  prefs,
  course,
  onDone,
}: {
  ev: EventInput;
  prefs: MenuPrefs;
  course: Course;
  onDone: (picks: DishPick[], skips: DietGroup[]) => void;
}) {
  const [list, setList] = useState<Shortlist | null>(null);
  const [ticked, setTicked] = useState<DishOption[]>([]);
  const [more, setMore] = useState<string[]>([]);
  const [gaps, setGaps] = useState<GuestGap[]>([]);
  const [skips, setSkips] = useState<DietGroup[]>([]);
  const [over, setOver] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [tries, setTries] = useState(0);

  useEffect(() => {
    let live = true;
    setList(null);
    setError("");
    setGaps([]);
    setSkips([]);
    setOver(0);
    post<Shortlist>({ event: ev, prefs, course })
      .then((d) => {
        if (!live) return;
        setList(d);
        const all = d.groups.flatMap((g) => g.options);
        setTicked(d.ticked.flatMap((ref) => all.find((o) => o.ref === ref) ?? []));
      })
      .catch(() => live && setError("Couldn't load dishes."));
    return () => {
      live = false;
    };
  }, [ev, prefs, course, tries]);

  // Questions open below the list: bring them into view.
  const askRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (gaps.length || over > 0) askRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [gaps, over]);

  const toggle = (o: DishOption) => {
    setGaps([]);
    setSkips([]);
    setOver(0);
    setTicked((t) => (t.some((x) => x.ref === o.ref) ? t.filter((x) => x.ref !== o.ref) : [...t, o]));
  };

  /** Non-veg guests aren't skipped when you say no: they share the veg dishes. */
  const finish = (picks: DishOption[], skipped: DietGroup[]) => onDone(picks.map(toPick), skipped.filter((g) => g !== "nonveg"));

  /** Ask about each group the dishes leave out, and about going over budget; then we're done. */
  async function check(picks: DishOption[], skipped: DietGroup[]) {
    setBusy(true);
    setError("");
    try {
      const { gaps: found, over: extra } = await post<{ gaps: GuestGap[]; over: number }>({ event: ev, prefs, course, check: picks.map(toPick) });
      const left = found.filter((g) => !skipped.includes(g.group));
      setGaps(left);
      if (left.length) return;
      if (extra > 0) setOver(extra);
      else finish(picks, skipped);
    } catch {
      setError("Couldn't check the dishes.");
    } finally {
      setBusy(false);
    }
  }

  if (error && !list)
    return (
      <div className="ml-9 mt-3 rounded-2xl bg-warn-soft p-3 text-[13px] text-warn">
        {error}{" "}
        <button className="font-bold underline" onClick={() => setTries((n) => n + 1)}>
          Try again
        </button>{" "}
        or{" "}
        <button className="font-bold underline" onClick={() => onDone([], [])}>
          continue without picking
        </button>
      </div>
    );
  if (!list) return <div className="ml-9 mt-3 animate-pulse rounded-2xl bg-white p-4 text-[13px] text-ink-3">Finding dishes within ₹{ev.budgetPerHead} a head…</div>;

  const gap = gaps[0];
  return (
    <div className="ml-9 mt-3 space-y-3">
      {list.groups.length === 0 && (
        <div className="rounded-2xl bg-white p-3 text-[13px] text-ink-2">
          Nothing near the venue fits here. Name a dish, or{" "}
          <button className="font-bold text-brand" onClick={() => onDone([], [])}>
            continue without picking
          </button>
          .
        </div>
      )}
      {list.minPerHead && (
        <div className="rounded-2xl bg-warn-soft p-3 text-[12px] font-semibold text-warn">
          With your courses and cuisines, the cheapest menu nearby is about ₹{list.minPerHead} a head, over your ₹{ev.budgetPerHead}. These are the lowest-cost options; you can drop a course later to fit.
        </div>
      )}
      {list.groups.map((g) => {
        const open = more.includes(g.request);
        // A ticked dish never hides behind "Show more".
        const shown = g.options.filter((o, i) => open || i < SHORT || ticked.some((t) => t.ref === o.ref));
        return (
          <section key={g.request} className="overflow-hidden rounded-2xl bg-white ring-1 ring-line">
            <div className="px-3 pt-2.5 text-[13px] font-extrabold">{g.label}</div>
            {g.note && <div className="px-3 text-[11px] font-semibold text-warn">{g.note}</div>}
            <ul className="divide-y divide-line">
              {shown.map((o) => {
                const on = ticked.some((t) => t.ref === o.ref);
                return (
                  <li key={o.ref}>
                    <label className={`flex cursor-pointer items-start gap-2.5 px-3 py-2.5 ${on ? "bg-brand-soft/60" : ""}`}>
                      <input type="checkbox" checked={on} disabled={busy} onChange={() => toggle(o)} className="mt-0.5 h-4 w-4 shrink-0 accent-[#ff5200]" />
                      <DishPhoto src={o.imageUrl} />
                      <span className="min-w-0 flex-1">
                        <span className="block text-[13px] font-bold leading-snug">{o.name}</span>
                        <span className="mt-0.5 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[11px] text-ink-3">
                          <span>{o.restaurantName}</span>
                          <StarBadge rating={o.rating} />
                          <Tag o={o} jain={ev.diet.jain > 0} />
                        </span>
                      </span>
                      <span className="shrink-0 text-right">
                        <span className="block text-[13px] font-extrabold">{inr(o.perHead)}</span>
                        <span className="block text-[10px] text-ink-3">a person</span>
                        {o.over > 0 && <span className="block text-[10px] font-bold text-warn">{list.minPerHead ? `+${inr(o.over)} in all` : `${inr(o.over)} over`}</span>}
                      </span>
                    </label>
                  </li>
                );
              })}
            </ul>
            {!open && g.options.length > shown.length && (
              <button onClick={() => setMore((m) => [...m, g.request])} className="w-full border-t border-line py-2 text-[12px] font-bold text-brand">
                Show {g.options.length - shown.length} more
              </button>
            )}
          </section>
        );
      })}

      {error && <div className="rounded-2xl bg-warn-soft p-3 text-[13px] text-warn">{error}</div>}
      {gap ? (
        <div ref={askRef} className="rounded-2xl bg-warn-soft p-3 ring-1 ring-warn/30">
          <div className="text-[13px] font-semibold text-ink">{gap.text}</div>
          <div className="mt-2 flex flex-wrap gap-2">
            {gap.offer && (
              <button
                disabled={busy}
                onClick={() => {
                  const next = [...ticked, gap.offer!];
                  setTicked(next);
                  check(next, skips);
                }}
                className="rounded-full bg-brand px-3.5 py-2 text-[12px] font-extrabold text-white disabled:opacity-40"
              >
                Add {gap.offer.name}
              </button>
            )}
            <button
              disabled={busy}
              onClick={() => {
                const next = [...skips, gap.group];
                setSkips(next);
                check(ticked, next);
              }}
              className="rounded-full bg-white px-3.5 py-2 text-[12px] font-bold text-ink-2 ring-1 ring-line disabled:opacity-40"
            >
              {gap.group === "nonveg" ? "No, veg is fine" : "No, they'll skip it"}
            </button>
          </div>
        </div>
      ) : over > 0 ? (
        <div ref={askRef} className="rounded-2xl bg-warn-soft p-3 ring-1 ring-warn/30">
          <div className="text-[13px] font-semibold text-ink">
            {list.minPerHead ? `These add ${inr(over)} to the cheapest menu.` : `These put the menu ${inr(over)} over your ₹${ev.budgetPerHead} a head.`} Add them anyway?
          </div>
          <div className="mt-2 flex flex-wrap gap-2">
            <button onClick={() => finish(ticked, skips)} className="rounded-full bg-brand px-3.5 py-2 text-[12px] font-extrabold text-white">
              Add anyway
            </button>
            <button onClick={() => setOver(0)} className="rounded-full bg-white px-3.5 py-2 text-[12px] font-bold text-ink-2 ring-1 ring-line">
              Change my picks
            </button>
          </div>
        </div>
      ) : list.groups.length > 0 ? (
        <button
          disabled={busy || !ticked.length}
          onClick={() => check(ticked, skips)}
          className="w-full rounded-2xl bg-ink px-4 py-2.5 text-[13px] font-extrabold text-white disabled:opacity-30"
        >
          {busy ? "Checking…" : ticked.length > 1 ? `Add ${ticked.length} dishes` : "Add"}
        </button>
      ) : null}
    </div>
  );
}

/** Jain labels only matter when the event has Jain guests. */
function Tag({ o, jain }: { o: DishOption; jain: boolean }) {
  return (
    <span className="inline-flex items-center gap-1 font-semibold text-ink-2">
      <DietMark veg={o.isVeg} />
      {!o.isVeg ? "Non-veg" : jain && o.jain === "tagged" ? "Jain" : jain && o.jain === "inferred" ? "Jain? confirm" : "Veg"}
    </span>
  );
}
