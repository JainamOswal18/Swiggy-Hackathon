"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { Stepper } from "@/components/stepper";
import { DietMark, DishTile, inr, Screen, StarBadge, TopBar } from "@/components/ui";
import { DEFAULT_EVENT, loadEvent, saveEvent, savePlan } from "@/lib/event-store";
import type { MenuReview } from "@/lib/gemini";
import type { EventInput, Plan, PlanLine, PlanResult } from "@/lib/types";

const GROUP_LABEL = { jain: "Jain", veg: "Veg", nonveg: "Non-veg" } as const;

export default function Plans() {
  const router = useRouter();
  const [ev, setEv] = useState<EventInput | null>(null);
  const [result, setResult] = useState<PlanResult | null>(null);
  const [review, setReview] = useState<MenuReview | null>(null);
  const [selected, setSelected] = useState(0);
  const [loading, setLoading] = useState(true);
  const [source, setSource] = useState<{ dataSource: string; restaurantsSearched: number } | null>(null);
  const [confirmed, setConfirmed] = useState<Record<string, boolean>>({});
  const reqId = useRef(0);

  useEffect(() => setEv(loadEvent() ?? DEFAULT_EVENT), []);

  const fetchPlans = useCallback(async (e: EventInput) => {
    const id = ++reqId.current;
    setLoading(true);
    try {
      const res = await fetch("/api/plan", { method: "POST", body: JSON.stringify(e) });
      const data = await res.json();
      if (id !== reqId.current) return;
      setResult(data.result);
      setReview(data.review);
      setSource({ dataSource: data.dataSource, restaurantsSearched: data.restaurantsSearched });
      setSelected(0);
    } finally {
      if (id === reqId.current) setLoading(false);
    }
  }, []);

  // Re-plan whenever headcount or budget changes (debounced).
  useEffect(() => {
    if (!ev) return;
    saveEvent(ev);
    const t = setTimeout(() => fetchPlans(ev), 350);
    return () => clearTimeout(t);
  }, [ev, fetchPlans]);

  if (!ev) return null;
  const budget = ev.headcount * ev.budgetPerHead;
  const plan = result?.ok ? result.plans[Math.min(selected, result.plans.length - 1)] : null;
  const pending = plan?.confirm.filter((c) => !confirmed[c]) ?? [];

  const setHeadcount = (n: number) =>
    setEv((e) => {
      if (!e) return e;
      const fixed = e.diet.jain + e.diet.nonveg;
      return n >= fixed ? { ...e, headcount: n, diet: { ...e.diet, veg: n - fixed } } : e;
    });

  return (
    <>
      <TopBar title={ev.name} subtitle={`${ev.clubName} · ${ev.date} · food by ${ev.time}`} back="/clubs/new" />
      <Screen className="bg-[#f2f2f7] pb-28">
        {/* F3: edit and the plan rebuilds */}
        <section className="mx-3 mt-3 rounded-3xl bg-white p-4">
          <div className="flex items-center justify-between">
            <div>
              <div className="text-xs font-semibold text-ink-3">People</div>
              <Stepper value={ev.headcount} step={5} onChange={setHeadcount} />
            </div>
            <div>
              <div className="text-xs font-semibold text-ink-3">Per head</div>
              <Stepper value={ev.budgetPerHead} step={5} prefix="₹" onChange={(n) => setEv({ ...ev, budgetPerHead: n })} />
            </div>
          </div>
          <div className="mt-3 flex gap-3 text-xs text-ink-2">
            <span className="flex items-center gap-1">
              <DietMark veg /> {ev.diet.veg} veg
            </span>
            <span className="flex items-center gap-1">
              <DietMark veg /> {ev.diet.jain} Jain
            </span>
            <span className="flex items-center gap-1">
              <DietMark veg={false} /> {ev.diet.nonveg} non-veg
            </span>
            <span className="ml-auto font-bold text-ink">Budget {inr(budget)}</span>
          </div>
        </section>

        <SourceBanner source={source} />
        <AgentStatus loading={loading} review={review} />

        {result && !result.ok && !loading && (
          <section className="mx-3 mt-3 rounded-3xl bg-warn-soft p-4 text-[14px] text-ink-2 ring-1 ring-warn/30">
            <div className="text-base font-extrabold text-warn">No plan fits {inr(result.budget)}</div>
            <p className="mt-1">
              The cheapest plan costs {inr(result.minTotal)}, which is {inr(result.shortBy)} over budget.
            </p>
            <div className="mt-3 flex gap-2">
              <button
                className="flex-1 rounded-xl bg-white py-2 font-bold ring-1 ring-line"
                onClick={() => setEv({ ...ev, budgetPerHead: result.suggestBudgetPerHead })}
              >
                Raise to ₹{result.suggestBudgetPerHead}/head
              </button>
              <button
                className="flex-1 rounded-xl bg-white py-2 font-bold ring-1 ring-line"
                onClick={() => setHeadcount(result.suggestHeadcount)}
              >
                Cut to {result.suggestHeadcount} people
              </button>
            </div>
          </section>
        )}

        {result?.ok && (
          <>
            <div className="no-scrollbar mt-3 flex gap-2 overflow-x-auto px-3">
              {result.plans.map((p, i) => (
                <button
                  key={p.id}
                  onClick={() => setSelected(i)}
                  className={`w-[46%] shrink-0 rounded-2xl p-3 text-left ring-1 transition ${
                    i === selected ? "bg-ink text-white ring-ink" : "bg-white ring-line"
                  } ${loading ? "opacity-60" : ""}`}
                >
                  <div className={`text-[11px] font-bold uppercase tracking-wide ${i === selected ? "text-white/70" : "text-ink-3"}`}>
                    {p.label}
                  </div>
                  <div className="text-lg font-extrabold">{inr(p.total)}</div>
                  <div className={`text-xs ${i === selected ? "text-white/80" : "text-ink-3"}`}>
                    {inr(p.perHead)}/head · {p.orders.length} restaurant{p.orders.length > 1 ? "s" : ""}
                  </div>
                </button>
              ))}
            </div>
            {plan && <PlanDetail plan={plan} confirmed={confirmed} setConfirmed={setConfirmed} />}
          </>
        )}
      </Screen>

      {plan && (
        <div className="absolute inset-x-0 bottom-0 border-t border-line bg-white p-3">
          <button
            disabled={pending.length > 0 || loading}
            onClick={() => {
              savePlan(plan);
              router.push("/clubs/checkout");
            }}
            className="flex w-full items-center justify-between rounded-2xl bg-pay px-4 py-3.5 text-white disabled:opacity-40"
          >
            <span className="text-left text-xs">
              {plan.orders.length + (plan.supplies ? 1 : 0)} orders
              <br />
              <span className="text-[15px] font-extrabold">{inr(plan.total)}</span>
            </span>
            <span className="text-[15px] font-extrabold">
              {pending.length > 0 ? `Confirm ${pending.length} Jain item${pending.length > 1 ? "s" : ""}` : "Review orders ›"}
            </span>
          </button>
        </div>
      )}
    </>
  );
}

function SourceBanner({ source }: { source: { dataSource: string; restaurantsSearched: number } | null }) {
  if (!source) return null;
  if (source.dataSource === "sample")
    return (
      <a
        href="/api/swiggy/login?returnTo=/clubs/plan"
        className="mx-3 mt-3 flex items-center justify-between rounded-2xl bg-brand-soft px-4 py-2.5 text-[13px] ring-1 ring-brand/30"
      >
        <span className="text-ink-2">Showing sample restaurants</span>
        <span className="font-extrabold text-brand">Connect Swiggy ›</span>
      </a>
    );
  return (
    <div className="mx-3 mt-3 flex items-center gap-2 rounded-2xl bg-veg/10 px-4 py-2.5 text-[13px] font-semibold text-veg">
      <span className="h-2 w-2 rounded-full bg-veg" />
      {source.dataSource === "live" ? "Live from Swiggy" : "Saved Swiggy results"} · {source.restaurantsSearched} restaurants near
      the venue
    </div>
  );
}

function AgentStatus({ loading, review }: { loading: boolean; review: MenuReview | null }) {
  return (
    <section className="mx-3 mt-3 flex items-start gap-3 rounded-2xl bg-white px-4 py-3 text-[13px] text-ink-2">
      <span className={`mt-0.5 text-lg ${loading ? "animate-pulse" : ""}`}>✨</span>
      <div>
        {loading ? (
          <span>Searching restaurants near the venue, reading menus and building plans…</span>
        ) : (
          <>
            <span>
              Checked menus for diet tags{review?.source === "gemini" ? " with Gemini" : ""}. Every plan fits the budget, including
              delivery, taxes and supplies.
            </span>
            {review && review.excluded.length > 0 && (
              <div className="mt-1 text-warn">
                Removed for your note: {review.excluded.map((e) => `${e.name} (${e.reason})`).join("; ")}
              </div>
            )}
          </>
        )}
      </div>
    </section>
  );
}

function PlanDetail({
  plan,
  confirmed,
  setConfirmed,
}: {
  plan: Plan;
  confirmed: Record<string, boolean>;
  setConfirmed: (f: (c: Record<string, boolean>) => Record<string, boolean>) => void;
}) {
  const pct = Math.min(100, (plan.total / plan.budget) * 100);
  return (
    <div className="space-y-3 px-3 pt-3">
      <section className="rounded-3xl bg-white p-4">
        <div className="flex items-baseline justify-between">
          <span className="text-[15px] font-extrabold">{inr(plan.total)} of {inr(plan.budget)}</span>
          <span className="text-xs font-bold text-veg">{inr(plan.budget - plan.total)} left</span>
        </div>
        <div className="mt-2 h-2.5 overflow-hidden rounded-full bg-line">
          <div className="h-full rounded-full bg-veg transition-all" style={{ width: `${pct}%` }} />
        </div>
        {plan.notes.length > 0 && (
          <ul className="mt-2 space-y-0.5 text-xs text-ink-3">
            {plan.notes.map((n) => (
              <li key={n}>• {n}</li>
            ))}
          </ul>
        )}
      </section>

      {plan.confirm.length > 0 && (
        <section className="rounded-3xl bg-warn-soft p-4 ring-1 ring-warn/30">
          <div className="text-[14px] font-extrabold text-warn">Confirm these are Jain</div>
          <p className="mt-0.5 text-xs text-ink-2">The menu doesn&apos;t tag them as Jain; their name or description suggests it.</p>
          {plan.confirm.map((c) => (
            <label key={c} className="mt-2 flex items-center gap-2 text-[13px] font-semibold">
              <input
                type="checkbox"
                className="h-4 w-4 accent-[#c25e00]"
                checked={!!confirmed[c]}
                onChange={(e) => setConfirmed((s) => ({ ...s, [c]: e.target.checked }))}
              />
              {c}
            </label>
          ))}
        </section>
      )}

      {plan.orders.map((o) => (
        <section key={o.restaurantId} className="overflow-hidden rounded-3xl bg-white">
          <div className="flex items-center gap-3 border-b border-line p-3">
            <DishTile emoji={o.emoji} hue={o.hue} imageUrl={o.imageUrl} className="h-12 w-12 rounded-xl [&>span]:text-2xl" />
            <div className="min-w-0 flex-1">
              <div className="truncate text-[15px] font-extrabold">{o.restaurantName}</div>
              <div className="flex items-center gap-1 text-xs text-ink-3">
                <StarBadge rating={o.rating} /> • arrives in ~{o.etaMins} mins
              </div>
            </div>
            <div className="text-right text-[15px] font-extrabold">{inr(o.total)}</div>
          </div>
          <ul className="divide-y divide-line px-3">
            {o.lines.map((l) => (
              <Line key={l.itemId + l.group} l={l} />
            ))}
          </ul>
          <div className="bg-[#fafafa] px-3 py-2 text-[11px] text-ink-3">
            Items {inr(o.itemTotal)} · delivery {inr(o.deliveryFee)} · platform {inr(o.platformFee)} · GST {inr(o.gst)}
          </div>
        </section>
      ))}

      {plan.supplies && (
        <section className="overflow-hidden rounded-3xl bg-white">
          <div className="flex items-center gap-3 border-b border-line bg-mart p-3">
            <span className="grid h-12 w-12 place-items-center rounded-xl bg-white text-2xl">🧺</span>
            <div className="flex-1">
              <div className="text-[15px] font-extrabold">Instamart supplies</div>
              <div className="text-xs text-ink-3">arrives in ~10 mins</div>
            </div>
            <div className="text-[15px] font-extrabold">{inr(plan.supplies.total)}</div>
          </div>
          <ul className="divide-y divide-line px-3">
            {plan.supplies.lines.map((s) => (
              <li key={s.productId} className="flex items-center gap-2 py-2.5 text-[13px]">
                <span className="text-lg">{s.emoji}</span>
                <span className="flex-1">
                  <span className="font-semibold">{s.name}</span>
                  <span className="block text-xs text-ink-3">{s.packLabel}</span>
                </span>
                <span className="text-ink-3">{s.qty} ×</span>
                <span className="w-14 text-right font-semibold">{inr(s.total)}</span>
              </li>
            ))}
          </ul>
          <div className="bg-[#fafafa] px-3 py-2 text-[11px] text-ink-3">
            Items {inr(plan.supplies.itemTotal)} · handling {inr(plan.supplies.handlingFee)} · free delivery
          </div>
        </section>
      )}

      <Link href="/clubs/new" className="block py-2 text-center text-[13px] font-bold text-brand">
        Edit diet split or notes
      </Link>
    </div>
  );
}

function Line({ l }: { l: PlanLine }) {
  return (
    <li className="flex items-start gap-2 py-2.5">
      <span className="mt-1">
        <DietMark veg={l.isVeg} />
      </span>
      <div className="min-w-0 flex-1">
        <div className="text-[13px] font-semibold leading-snug">{l.name}</div>
        <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px]">
          <span className="rounded bg-[#f2f2f7] px-1.5 py-0.5 font-semibold text-ink-2">
            {GROUP_LABEL[l.group]} · {l.people} people
          </span>
          {l.group === "jain" && l.jain === "tagged" && (
            <span className="rounded bg-veg/10 px-1.5 py-0.5 font-semibold text-veg">Related to Jain</span>
          )}
          {l.group === "jain" && l.jain === "inferred" && (
            <span className="rounded bg-warn-soft px-1.5 py-0.5 font-semibold text-warn">Jain? confirm</span>
          )}
          {l.nong && <span className="font-semibold text-[#d88400]">No Onion No Garlic</span>}
          {l.fallback && <span className="rounded bg-warn-soft px-1.5 py-0.5 font-semibold text-warn">Veg swap</span>}
          {l.kind === "side" && <span className="text-ink-3">Side</span>}
        </div>
      </div>
      <div className="shrink-0 text-right text-[13px]">
        <div className="font-semibold">{inr(l.total)}</div>
        <div className="text-[11px] text-ink-3">
          {l.qty} × ₹{l.unitPrice}
        </div>
      </div>
    </li>
  );
}
