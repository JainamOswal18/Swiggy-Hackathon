"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { Bubble, Typing } from "@/components/chat";
import { Stepper } from "@/components/stepper";
import { Sheet } from "@/components/sheet";
import { DietMark, DishTile, inr, Screen, StarBadge, TopBar } from "@/components/ui";
import { DEFAULT_EVENT, loadEvent, loadMenu, saveEvent, saveMenu, savePlan, type ChatMessage } from "@/lib/event-store";
import { COURSE_EMOJI, COURSE_LABEL, CUISINE_LABEL } from "@/lib/menu/classify";
import {
  COURSES,
  CUISINES,
  type Course,
  type CourseOption,
  type CourseView,
  type Cuisine,
  type EventInput,
  type MenuOp,
  type MenuResult,
  type Plan,
  type Priority,
  type Product,
  type Suggestion,
  type SuppliesLine,
} from "@/lib/types";

interface Meta {
  dataSource: string;
  restaurantsSearched: number;
  review?: { source: string; excluded: { name: string; reason: string }[]; inferred: number };
}

const PRIORITIES: { id: Priority; label: string }[] = [
  { id: "rated", label: "Best taste" },
  { id: "value", label: "Stretch budget" },
  { id: "fewest", label: "Fewest deliveries" },
];

/**
 * The menu builder: one card per course, each from whichever restaurant
 * suits it (or Instamart for drinks). Change any item, change quantities,
 * add or drop courses, or ask Swiggy in plain words. Every change is
 * re-priced by code and checked against the budget.
 */
export default function MenuBuilder() {
  const router = useRouter();
  const [ev, setEv] = useState<EventInput | null>(null);
  const [res, setRes] = useState<MenuResult | null>(null);
  const [meta, setMeta] = useState<Meta | null>(null);
  const [chat, setChat] = useState<ChatMessage[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [confirmed, setConfirmed] = useState<Record<string, boolean>>({});
  const [swap, setSwap] = useState<CourseView | null>(null);
  const [adding, setAdding] = useState(false);
  const [im, setIm] = useState<{ line?: SuppliesLine } | null>(null);
  const [chatOpen, setChatOpen] = useState(false);
  const reqId = useRef(0);

  useEffect(() => {
    const e = loadEvent() ?? DEFAULT_EVENT;
    const m = loadMenu();
    if (!m) {
      router.replace("/clubs/menu");
      return;
    }
    setEv(e);
    setRes(m.result);
    setChat(m.chat);
  }, [router]);

  useEffect(() => {
    if (res) saveMenu({ spec: res.spec, result: res, chat });
  }, [res, chat]);

  /** Re-price the menu with edits. Returns the plain-language changes. */
  const run = useCallback(
    async (ops: MenuOp[], e?: EventInput): Promise<string[] | null> => {
      if (!res || !ev) return null;
      const event = e ?? ev;
      const id = ++reqId.current;
      setLoading(true);
      setError("");
      try {
        const r = await fetch("/api/menu", { method: "POST", body: JSON.stringify({ event, spec: res.spec, ops }) });
        const data = await r.json();
        if (!r.ok) throw new Error(data.error);
        if (id !== reqId.current) return null;
        setRes(data.result);
        setMeta({ dataSource: data.dataSource, restaurantsSearched: data.restaurantsSearched, review: data.review });
        if (data.event.budgetPerHead !== event.budgetPerHead) {
          const next = { ...event, budgetPerHead: data.event.budgetPerHead };
          setEv(next);
          saveEvent(next);
        }
        return data.changes;
      } catch (err) {
        if (id === reqId.current) setError(String(err instanceof Error ? err.message : err));
        return null;
      } finally {
        if (id === reqId.current) setLoading(false);
      }
    },
    [res, ev],
  );
  const runRef = useRef(run);
  useEffect(() => {
    runRef.current = run;
  }, [run]);

  // Headcount and budget edits re-price after a short pause.
  const [pendingEv, setPendingEv] = useState<EventInput | null>(null);
  function setEvent(e: EventInput, reprice = true) {
    setEv(e);
    saveEvent(e);
    if (reprice) setPendingEv(e);
  }
  useEffect(() => {
    if (!pendingEv) return;
    const t = setTimeout(() => {
      setPendingEv(null);
      runRef.current([], pendingEv);
    }, 400);
    return () => clearTimeout(t);
  }, [pendingEv]);

  // First visit: one quiet refresh for the source banner and review notes.
  const refreshed = useRef(false);
  useEffect(() => {
    if (!res || refreshed.current) return;
    refreshed.current = true;
    runRef.current([]);
  }, [res]);

  if (!ev || !res) return null;
  const plan = res.plan;
  const courses = plan.courses ?? [];
  const pending = plan.confirm.filter((c) => !confirmed[c]);
  const canOrder = !loading && !res.conflict && res.over <= 0 && pending.length === 0 && plan.orders.length + (plan.supplies ? 1 : 0) > 0;

  const setHeadcount = (n: number) => {
    const fixed = ev.diet.jain + ev.diet.nonveg;
    if (n >= fixed) setEvent({ ...ev, headcount: n, diet: { ...ev.diet, veg: n - fixed } });
  };

  return (
    <>
      <TopBar
        title={ev.name}
        subtitle={`${ev.clubName} · ${ev.date} · food by ${ev.time}`}
        back="/clubs/menu"
        right={
          <Link href="/clubs/menu" className="rounded-full bg-[#f2f2f7] px-3 py-1.5 text-[12px] font-bold text-ink-2">
            Answers
          </Link>
        }
      />
      <Screen className="bg-[#f2f2f7] pb-40">
        <section className="mx-3 mt-3 rounded-3xl bg-white p-4">
          <div className="flex items-center justify-between">
            <div>
              <div className="text-xs font-semibold text-ink-3">People</div>
              <Stepper value={ev.headcount} step={5} onChange={setHeadcount} />
            </div>
            <div>
              <div className="text-xs font-semibold text-ink-3">Per head</div>
              <Stepper value={ev.budgetPerHead} step={10} prefix="₹" onChange={(n) => setEvent({ ...ev, budgetPerHead: n })} />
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
          </div>
        </section>

        <SourceBanner meta={meta} />
        <Budget plan={plan} over={res.over} loading={loading} />

        {error && <div className="mx-3 mt-3 rounded-2xl bg-warn-soft p-3 text-[13px] text-warn">{error}</div>}

        {res.conflict && (
          <section className="mx-3 mt-3 rounded-3xl bg-warn-soft p-4 ring-1 ring-warn/30">
            <div className="text-[13px] font-extrabold text-warn">{res.conflict.text}</div>
            <div className="mt-2 space-y-2">
              {res.conflict.fixes.map((s) => (
                <button
                  key={s.label}
                  disabled={loading}
                  onClick={() => run(s.ops)}
                  className="flex w-full items-center justify-between gap-2 rounded-2xl bg-white p-3 text-left ring-1 ring-line disabled:opacity-50"
                >
                  <span className="text-[13px] font-bold">{s.label}</span>
                  {s.saves !== 0 && (
                    <span className={`shrink-0 text-[12px] font-extrabold ${s.saves > 0 ? "text-veg" : "text-warn"}`}>
                      {s.saves > 0 ? "−" : "+"}
                      {inr(Math.abs(s.saves))}
                    </span>
                  )}
                </button>
              ))}
            </div>
          </section>
        )}

        {res.over > 0 && res.suggestions.length > 0 && (
          <section className="mx-3 mt-3 rounded-3xl bg-warn-soft p-4 ring-1 ring-warn/30">
            <div className="text-[14px] font-extrabold text-warn">{inr(res.over)} over budget. Ways to fit:</div>
            <div className="mt-2 space-y-2">
              {res.suggestions.map((s) => (
                <button
                  key={s.label}
                  disabled={loading}
                  onClick={() => run(s.ops)}
                  className="block w-full rounded-2xl bg-white p-3 text-left ring-1 ring-line disabled:opacity-50"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[13px] font-bold">{s.label}</span>
                    <span className="shrink-0 text-[12px] font-extrabold text-veg">−{inr(s.saves)}</span>
                  </div>
                  {s.details && (
                    <ul className="mt-1 space-y-0.5 text-[11px] text-ink-3">
                      {s.details.map((d) => (
                        <li key={d}>• {d}</li>
                      ))}
                    </ul>
                  )}
                </button>
              ))}
              <button
                disabled={loading}
                onClick={() => setEvent({ ...ev, budgetPerHead: Math.ceil(plan.total / ev.headcount / 5) * 5 })}
                className="block w-full rounded-2xl bg-white/60 p-2.5 text-center text-[12px] font-bold text-ink-2 ring-1 ring-line"
              >
                Or raise the budget to ₹{Math.ceil(plan.total / ev.headcount / 5) * 5}/head
              </button>
            </div>
          </section>
        )}

        <div className="no-scrollbar mx-3 mt-3 flex items-center gap-2 overflow-x-auto">
          <span className="shrink-0 text-[12px] font-bold text-ink-3">Prefer</span>
          {PRIORITIES.map((p) => (
            <button
              key={p.id}
              disabled={loading}
              onClick={() => run([{ op: "set_priority", priority: p.id }])}
              className={`shrink-0 rounded-full px-3 py-1.5 text-[12px] font-bold ring-1 ${
                res.spec.priority === p.id ? "bg-ink text-white ring-ink" : "bg-white text-ink-2 ring-line"
              }`}
            >
              {p.label}
            </button>
          ))}
        </div>

        {meta?.review && meta.review.excluded.length > 0 && (
          <div className="mx-3 mt-3 rounded-2xl bg-white px-4 py-2.5 text-[12px] text-ink-2">
            <span className="font-bold text-warn">Kept off the menu for your note: </span>
            {meta.review.excluded.map((e) => `${e.name} (${e.reason})`).join("; ")}
          </div>
        )}

        {plan.confirm.length > 0 && (
          <section className="mx-3 mt-3 rounded-3xl bg-warn-soft p-4 ring-1 ring-warn/30">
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

        <div className={`space-y-3 px-3 pt-3 transition-opacity ${loading ? "opacity-60" : ""}`}>
          {courses.map((c) => (
            <CourseCard key={c.id} c={c} busy={loading} onSwap={() => setSwap(c)} onChangeIm={(line) => setIm({ line })} run={run} />
          ))}
          <button
            onClick={() => setAdding(true)}
            className="w-full rounded-3xl border-2 border-dashed border-line bg-white/50 py-3.5 text-[14px] font-extrabold text-brand"
          >
            + Add a course
          </button>
          <Supplies plan={plan} busy={loading} run={run} onAdd={() => setIm({})} onChange={(line) => setIm({ line })} />
          <Orders plan={plan} />
        </div>
      </Screen>

      <div className="absolute inset-x-0 bottom-0 space-y-2 border-t border-line bg-white p-3">
        <button
          onClick={() => setChatOpen(true)}
          className="flex w-full items-center gap-2 rounded-2xl bg-[#f2f2f7] px-4 py-2.5 text-left text-[13px] text-ink-3"
        >
          <span className="grid h-6 w-6 place-items-center rounded-full bg-gradient-to-br from-brand to-[#ff8a3d] text-[11px] text-white">✦</span>
          <span className="flex-1">Ask Swiggy: “make the starter Chinese”, “save ₹500”…</span>
        </button>
        <button
          disabled={!canOrder}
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
            {res.conflict
              ? "Choose what to change"
              : res.over > 0
              ? `${inr(res.over)} over budget`
              : pending.length > 0
                ? `Confirm ${pending.length} Jain item${pending.length > 1 ? "s" : ""}`
                : "Review orders ›"}
          </span>
        </button>
      </div>

      {swap && (
        <SwapSheet
          course={swap}
          ev={ev}
          res={res}
          onClose={() => setSwap(null)}
          onPick={async (ops) => {
            setSwap(null);
            await run(ops);
          }}
        />
      )}
      {im && (
        <InstamartSheet
          line={im.line}
          headcount={ev.headcount}
          onClose={() => setIm(null)}
          onPick={async (op) => {
            setIm(null);
            await run([op]);
          }}
        />
      )}
      {adding && (
        <AddCourseSheet
          have={courses.map((c) => c.course)}
          onClose={() => setAdding(false)}
          onAdd={async (op) => {
            setAdding(false);
            await run([op]);
          }}
        />
      )}
      {chatOpen && (
        <ChatSheet
          ev={ev}
          res={res}
          chat={chat}
          setChat={setChat}
          run={run}
          onResult={(r, e) => {
            setRes(r);
            if (e.budgetPerHead !== ev.budgetPerHead) setEvent(e, false);
          }}
          onClose={() => setChatOpen(false)}
        />
      )}
    </>
  );
}

function SourceBanner({ meta }: { meta: Meta | null }) {
  if (!meta) return null;
  if (meta.dataSource === "sample")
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
      {meta.dataSource === "live" ? "Live from Swiggy" : "Saved Swiggy results"} · {meta.restaurantsSearched} restaurants
      {meta.review?.source === "gemini" ? " · menus checked by Gemini" : ""}
    </div>
  );
}

function Budget({ plan, over, loading }: { plan: Plan; over: number; loading: boolean }) {
  const pct = Math.min(100, (plan.total / plan.budget) * 100);
  return (
    <section className="mx-3 mt-3 rounded-3xl bg-white p-4">
      <div className="flex items-baseline justify-between">
        <span className="text-[15px] font-extrabold">
          {inr(plan.total)} <span className="text-[13px] font-semibold text-ink-3">of {inr(plan.budget)}</span>
        </span>
        {loading ? (
          <span className="animate-pulse text-xs font-bold text-ink-3">Re-pricing…</span>
        ) : over > 0 ? (
          <span className="text-xs font-bold text-warn">{inr(over)} over</span>
        ) : (
          <span className="text-xs font-bold text-veg">{inr(plan.budget - plan.total)} left</span>
        )}
      </div>
      <div className="mt-2 h-2.5 overflow-hidden rounded-full bg-line">
        <div className={`h-full rounded-full transition-all ${over > 0 ? "bg-warn" : "bg-veg"}`} style={{ width: `${pct}%` }} />
      </div>
      <div className="mt-1.5 text-[11px] text-ink-3">
        {inr(plan.perHead)}/head, including delivery, platform fee, GST{plan.supplies ? " and Instamart" : ""}
      </div>
    </section>
  );
}

function CourseCard({
  c,
  busy,
  onSwap,
  onChangeIm,
  run,
}: {
  c: CourseView;
  busy: boolean;
  onSwap: () => void;
  onChangeIm: (line: SuppliesLine) => void;
  run: (ops: MenuOp[]) => Promise<unknown>;
}) {
  const empty = c.lines.length === 0 && c.drinks.length === 0;
  return (
    <section className="overflow-hidden rounded-3xl bg-white">
      <div className="flex items-center gap-3 border-b border-line p-3">
        <span className="grid h-11 w-11 place-items-center rounded-xl bg-[#fff1e8] text-2xl">{COURSE_EMOJI[c.course]}</span>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5 text-[15px] font-extrabold">
            {COURSE_LABEL[c.course]}
            {c.cuisine !== "any" && c.source !== "instamart" && (
              <span className="rounded-full bg-[#f2f2f7] px-2 py-0.5 text-[11px] font-bold text-ink-2">{CUISINE_LABEL[c.cuisine]}</span>
            )}
          </div>
          <div className="truncate text-xs text-ink-3">{empty ? "Nothing found" : `from ${c.from.join(" + ")}`}</div>
        </div>
        <div className="text-right">
          <div className="text-[15px] font-extrabold">{inr(c.cost)}</div>
          <div className="text-[10px] text-ink-3">items</div>
        </div>
      </div>

      {c.lines.length > 0 && (
        <ul className="divide-y divide-line px-3">
          {c.lines.map((l) => (
            <li key={l.itemId + l.group} className="flex items-start gap-2 py-2.5">
              <span className="mt-1">
                <DietMark veg={l.isVeg} />
              </span>
              <div className="min-w-0 flex-1">
                <div className="text-[13px] font-semibold leading-snug">{l.name}</div>
                <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px]">
                  <span className="text-ink-3">{l.restaurantName}</span>
                  <span className="rounded bg-[#f2f2f7] px-1.5 py-0.5 font-semibold text-ink-2">
                    {l.groupLabel ?? { jain: "Jain", veg: "Veg", nonveg: "Non-veg" }[l.group]} · {l.people}
                  </span>
                  {l.jain === "tagged" && l.group === "jain" && <span className="rounded bg-veg/10 px-1.5 py-0.5 font-semibold text-veg">Jain</span>}
                  {l.jain === "inferred" && l.group === "jain" && (
                    <span className="rounded bg-warn-soft px-1.5 py-0.5 font-semibold text-warn">Jain? confirm</span>
                  )}
                  {l.fallback && <span className="rounded bg-warn-soft px-1.5 py-0.5 font-semibold text-warn">Veg for non-veg</span>}
                </div>
              </div>
              <div className="shrink-0 text-right">
                <QtyStepper
                  qty={l.qty}
                  disabled={busy}
                  onChange={(q) => run([{ op: "set_qty", courseId: c.id, group: l.group, qty: q }])}
                />
                <div className="mt-0.5 text-[11px] text-ink-3">
                  ₹{l.unitPrice} · {inr(l.total)}
                </div>
              </div>
            </li>
          ))}
        </ul>
      )}
      {c.drinks.length > 0 && (
        <ul className="divide-y divide-line px-3">
          {c.drinks.map((d) => (
            <InstamartRow key={d.productId} line={d} busy={busy} run={run} onChange={() => onChangeIm(d)} />
          ))}
        </ul>
      )}
      {c.notes.length > 0 && (
        <div className="px-3 pb-1 pt-2 text-[11px] text-ink-3">
          {c.notes.map((n) => (
            <div key={n}>• {n}</div>
          ))}
        </div>
      )}
      <div className="flex items-center gap-2 border-t border-line px-3 py-2">
        <button disabled={busy} onClick={onSwap} className="rounded-full bg-brand-soft px-3 py-1.5 text-[12px] font-extrabold text-brand">
          ⇄ Change order
        </button>
        {c.course === "drink" && (
          <button
            disabled={busy}
            onClick={() => run([{ op: "set_source", courseId: c.id, source: c.source === "instamart" ? "restaurant" : "instamart" }])}
            className="rounded-full bg-[#f2f2f7] px-3 py-1.5 text-[12px] font-bold text-ink-2"
          >
            {c.source === "instamart" ? "From a restaurant" : "From Instamart"}
          </button>
        )}
        {c.locked && (
          <button
            disabled={busy}
            onClick={() => run([{ op: "unlock", courseId: c.id }])}
            className="rounded-full bg-[#f2f2f7] px-3 py-1.5 text-[12px] font-bold text-ink-2"
          >
            Let Swiggy choose
          </button>
        )}
        <button
          disabled={busy}
          onClick={() => run([{ op: "remove_course", courseId: c.id }])}
          className="ml-auto text-[12px] font-bold text-ink-3"
        >
          Remove
        </button>
      </div>
    </section>
  );
}

function QtyStepper({ qty, disabled, onChange }: { qty: number; disabled: boolean; onChange: (q: number) => void }) {
  return (
    <div className="inline-flex h-7 items-center rounded-lg border border-line text-veg">
      <button disabled={disabled || qty <= 1} className="w-7 text-base font-bold disabled:opacity-30" onClick={() => onChange(qty - 1)}>
        −
      </button>
      <span className="w-6 text-center text-[12px] font-extrabold text-ink">{qty}</span>
      <button disabled={disabled} className="w-7 text-base font-bold" onClick={() => onChange(qty + 1)}>
        +
      </button>
    </div>
  );
}

function SwapSheet({
  course,
  ev,
  res,
  onClose,
  onPick,
}: {
  course: CourseView;
  ev: EventInput;
  res: MenuResult;
  onClose: () => void;
  onPick: (ops: MenuOp[]) => void;
}) {
  // Cuisine chips only filter the list; nothing changes until a dish is tapped.
  const [filter, setFilter] = useState<Cuisine | "all">("all");
  const [options, setOptions] = useState<CourseOption[] | null>(null);
  useEffect(() => {
    let live = true;
    setOptions(null);
    fetch("/api/menu/options", {
      method: "POST",
      body: JSON.stringify({ event: ev, spec: res.spec, courseId: course.id, cuisine: filter === "all" ? undefined : filter }),
    })
      .then((r) => r.json())
      .then((d) => {
        if (!live) return;
        setOptions(d.options ?? []);
      })
      .catch(() => live && setOptions([]));
    return () => {
      live = false;
    };
  }, [ev, res.spec, course.id, filter]);

  const browsable = course.source === "restaurant" && course.course !== "drink";
  const others = options?.filter((o) => !o.current) ?? [];
  const name = COURSE_LABEL[course.course].toLowerCase();
  return (
    <Sheet title={`Change the ${name}`} onClose={onClose} tall>
      {(course.lines.length > 0 || course.drinks.length > 0) && (
        <div className="mb-3 rounded-2xl bg-veg/5 p-3 ring-1 ring-veg/40">
          <div className="text-[11px] font-bold uppercase tracking-wide text-veg">Now on the menu</div>
          {course.lines.map((l) => (
            <div key={l.itemId + l.group} className="mt-0.5 text-[13px]">
              <span className="font-bold">{l.name}</span>
              <span className="text-[11px] text-ink-3">
                {" "}
                · {l.restaurantName} · {l.groupLabel ?? { jain: "Jain", veg: "Veg", nonveg: "Non-veg" }[l.group]}
              </span>
            </div>
          ))}
          {course.drinks.map((d) => (
            <div key={d.productId} className="mt-0.5 text-[13px] font-bold">
              {d.name}
            </div>
          ))}
        </div>
      )}
      {browsable && (
        <div className="no-scrollbar -mx-4 mb-3 flex gap-2 overflow-x-auto px-4">
          {(["all", ...CUISINES] as (Cuisine | "all")[]).map((cu) => (
            <button
              key={cu}
              onClick={() => setFilter(cu)}
              className={`shrink-0 rounded-full px-3 py-1.5 text-[12px] font-bold ring-1 ${
                filter === cu ? "bg-ink text-white ring-ink" : "bg-white text-ink-2 ring-line"
              }`}
            >
              {cu === "all" ? "All cuisines" : CUISINE_LABEL[cu]}
            </button>
          ))}
        </div>
      )}
      <div className="mb-1.5 text-[12px] font-bold text-ink-3">
        {filter === "all" ? "Dishes nearby" : `${CUISINE_LABEL[filter]} ${name} nearby`} · tap one to use it · price change for the whole event
      </div>
      {!options && <div className="animate-pulse py-6 text-center text-[13px] text-ink-3">Finding options…</div>}
      {options && others.length === 0 && (
        <div className="py-6 text-center text-[13px] text-ink-3">
          {filter === "all" ? "No other options for this course." : `No ${CUISINE_LABEL[filter]} ${name} near the venue.`}
        </div>
      )}
      <div className="space-y-2">
        {others.map((o) => (
          <button
            key={o.id}
            onClick={() => onPick([{ op: "pick", courseId: course.id, picks: o.picks }])}
            className="flex w-full items-center gap-3 rounded-2xl bg-white p-3 text-left ring-1 ring-line active:bg-brand-soft"
          >
            <div className="min-w-0 flex-1">
              <div className="text-[13px] font-bold leading-snug">{o.label}</div>
              <div className="mt-0.5 flex items-center gap-1 text-[11px] text-ink-3">
                <span className="truncate">{o.restaurantName}</span>
                {o.rating ? <StarBadge rating={o.rating} /> : null}
              </div>
              {o.detail && <div className="mt-0.5 text-[11px] text-ink-3">{o.detail}</div>}
            </div>
            <div className="shrink-0 text-right">
              <span className={`text-[13px] font-extrabold ${o.delta > 0 ? "text-warn" : "text-veg"}`}>
                {o.delta > 0 ? "+" : o.delta < 0 ? "−" : "±"}
                {inr(Math.abs(o.delta))}
              </span>
              <div className="text-[10px] text-ink-3">{inr(o.perHead)}/head</div>
            </div>
          </button>
        ))}
      </div>
      {browsable && filter !== "all" && others.length > 0 && (
        <button
          onClick={() => onPick([{ op: "set_cuisine", courseId: course.id, cuisine: filter }])}
          className="mt-3 w-full py-2 text-center text-[12px] font-bold text-brand"
        >
          Or let Swiggy choose the best {CUISINE_LABEL[filter]} {name} for each group
        </button>
      )}
    </Sheet>
  );
}

function AddCourseSheet({ have, onClose, onAdd }: { have: Course[]; onClose: () => void; onAdd: (op: MenuOp) => void }) {
  const [course, setCourse] = useState<Course | null>(null);
  const [keyword, setKeyword] = useState("");
  return (
    <Sheet title="Add a course" onClose={onClose}>
      <div className="grid grid-cols-3 gap-2">
        {COURSES.map((c) => (
          <button
            key={c}
            onClick={() => (c === "drink" ? onAdd({ op: "add_course", course: c }) : setCourse(c))}
            className={`rounded-2xl p-3 text-center ring-1 ${course === c ? "bg-brand-soft ring-brand" : "bg-white ring-line"}`}
          >
            <div className="text-2xl">{COURSE_EMOJI[c]}</div>
            <div className="mt-1 text-[12px] font-bold">{COURSE_LABEL[c]}</div>
            {have.includes(c) && <div className="text-[10px] text-ink-3">shares the guests</div>}
          </button>
        ))}
      </div>
      {course && (
        <>
          <div className="mb-1.5 mt-4 text-[12px] font-bold text-ink-3">Cuisine</div>
          <div className="flex flex-wrap gap-2">
            {(["any", ...CUISINES] as (Cuisine | "any")[]).map((cu) => (
              <button
                key={cu}
                onClick={() => onAdd({ op: "add_course", course, cuisine: cu, keyword: keyword.trim().toLowerCase() || undefined })}
                className="rounded-full bg-white px-3 py-1.5 text-[12px] font-bold text-ink-2 ring-1 ring-line"
              >
                {CUISINE_LABEL[cu]}
              </button>
            ))}
          </div>
          <div className="mb-1.5 mt-4 text-[12px] font-bold text-ink-3">Or a specific dish</div>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (keyword.trim()) onAdd({ op: "add_course", course, keyword: keyword.trim().toLowerCase() });
            }}
            className="flex gap-2"
          >
            <input
              value={keyword}
              onChange={(e) => setKeyword(e.target.value)}
              placeholder="e.g. gulab jamun"
              className="min-w-0 flex-1 rounded-xl bg-[#f2f2f7] px-3 py-2.5 text-[14px] outline-none"
            />
            <button className="rounded-xl bg-brand px-4 text-[13px] font-extrabold text-white">Add</button>
          </form>
        </>
      )}
    </Sheet>
  );
}

const CHAT_IDEAS = ["Make it cheaper", "Add a dessert", "Make the starter Chinese", "Change the main to biryani", "Fewer restaurants please"];

function ChatSheet({
  ev,
  res,
  chat,
  setChat,
  run,
  onResult,
  onClose,
}: {
  ev: EventInput;
  res: MenuResult;
  chat: ChatMessage[];
  setChat: (f: (c: ChatMessage[]) => ChatMessage[]) => void;
  run: (ops: MenuOp[]) => Promise<string[] | null>;
  onResult: (r: MenuResult, e: EventInput) => void;
  onClose: () => void;
}) {
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const endRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [chat, busy]);

  async function send(raw: string) {
    const t = raw.trim();
    if (!t || busy) return;
    setText("");
    setChat((c) => [...c, { role: "me", text: t }]);
    setBusy(true);
    try {
      const history = chat.slice(-6).map((m) => ({ role: m.role === "me" ? "user" : "assistant", text: m.text }));
      const r = await fetch("/api/menu/chat", { method: "POST", body: JSON.stringify({ event: ev, spec: res.spec, message: t, history }) });
      const data = await r.json();
      if (!r.ok) throw new Error(data.error);
      setChat((c) => [...c, { role: "bot", text: data.reply, changes: data.changes, money: data.money, ask: data.ask }]);
      if (data.applied) onResult(data.result, data.event);
    } catch {
      setChat((c) => [...c, { role: "bot", text: "Sorry, something went wrong. Try again, or use Change order on the menu." }]);
    } finally {
      setBusy(false);
    }
  }

  /** Answer to "OK to replace a dish you picked?" */
  async function answer(ask: Suggestion, yes: boolean) {
    setChat((c) => [...c.map((m) => (m.ask === ask ? { ...m, ask: undefined } : m)), { role: "me", text: yes ? "Yes, go ahead" : "Keep my dishes" }]);
    if (!yes) return setChat((c) => [...c, { role: "bot", text: "Kept them as they are." }]);
    setBusy(true);
    const changes = await run(ask.ops);
    setChat((c) => [...c, changes ? { role: "bot", text: "Done.", changes } : { role: "bot", text: "Sorry, that didn't work. Nothing was changed." }]);
    setBusy(false);
  }

  return (
    <Sheet title="✦ Ask Swiggy" onClose={onClose} tall>
      <div className="space-y-2 pb-2">
        {chat.length === 0 && (
          <Bubble
            m={{
              role: "bot",
              text: "Tell me what to change: a cuisine, a dish, a course, quantities or the budget. I'll update the menu and re-check the total.",
            }}
          />
        )}
        {chat.map((m, i) => (
          <div key={i}>
            <Bubble m={m} />
            {m.ask && i === chat.length - 1 && !busy && (
              <div className="mt-2 space-y-2 pl-9">
                <ul className="space-y-0.5 text-[12px] text-ink-2">
                  {m.ask.details?.map((d) => (
                    <li key={d}>• {d}</li>
                  ))}
                </ul>
                <div className="flex flex-wrap gap-2">
                  <button onClick={() => answer(m.ask!, true)} className="rounded-full bg-brand px-3.5 py-2 text-[12px] font-extrabold text-white">
                    {m.ask.label} (−{inr(m.ask.saves)})
                  </button>
                  <button onClick={() => answer(m.ask!, false)} className="rounded-full bg-[#f2f2f7] px-3.5 py-2 text-[12px] font-bold text-ink-2">
                    Keep my dishes
                  </button>
                </div>
              </div>
            )}
          </div>
        ))}
        {busy && <Typing label="Updating the menu…" />}
        <div ref={endRef} />
      </div>
      <div className="sticky bottom-0 -mx-4 bg-white px-4 pt-2">
        <div className="no-scrollbar -mx-4 mb-2 flex gap-2 overflow-x-auto px-4">
          {CHAT_IDEAS.map((idea) => (
            <button
              key={idea}
              disabled={busy}
              onClick={() => send(idea)}
              className="shrink-0 rounded-full bg-brand-soft px-3 py-1.5 text-[12px] font-bold text-brand disabled:opacity-40"
            >
              {idea}
            </button>
          ))}
        </div>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            send(text);
          }}
          className="flex gap-2"
        >
          <input
            autoFocus
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder="e.g. paneer instead of dal for the main"
            className="min-w-0 flex-1 rounded-2xl bg-[#f2f2f7] px-4 py-3 text-[14px] outline-none"
          />
          <button
            disabled={!text.trim() || busy}
            className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl bg-brand text-lg font-bold text-white disabled:opacity-30"
          >
            ↑
          </button>
        </form>
      </div>
    </Sheet>
  );
}

/** One Instamart item: change it, set the packs, or remove it. */
function InstamartRow({ line, busy, run, onChange }: { line: SuppliesLine; busy: boolean; run: (ops: MenuOp[]) => Promise<unknown>; onChange: () => void }) {
  return (
    <li className="flex items-start gap-2 py-2.5 text-[13px]">
      <span className="pt-0.5 text-lg">{line.emoji}</span>
      <div className="min-w-0 flex-1">
        <div className="font-semibold leading-snug">{line.name}</div>
        <div className="text-[11px] text-ink-3">
          Instamart · {line.packLabel}
          {line.added ? " · added by you" : ""}
        </div>
        <div className="mt-1 flex gap-3 text-[11px] font-extrabold">
          <button disabled={busy} onClick={onChange} className="text-brand">
            Change order
          </button>
          <button disabled={busy} onClick={() => run([{ op: "im_qty", productId: line.productId, qty: 0 }])} className="text-ink-3">
            Remove
          </button>
        </div>
      </div>
      <div className="shrink-0 text-right">
        <QtyStepper qty={line.qty} disabled={busy} onChange={(q) => run([{ op: "im_qty", productId: line.productId, qty: q }])} />
        <div className="mt-0.5 text-[11px] text-ink-3">
          ₹{line.unitPrice} · {inr(line.total)}
        </div>
      </div>
    </li>
  );
}

function Supplies({
  plan,
  busy,
  run,
  onAdd,
  onChange,
}: {
  plan: Plan;
  busy: boolean;
  run: (ops: MenuOp[]) => Promise<unknown>;
  onAdd: () => void;
  onChange: (line: SuppliesLine) => void;
}) {
  const lines = (plan.supplies?.lines ?? []).filter((l) => l.course !== "drink");
  return (
    <section className="overflow-hidden rounded-3xl bg-white">
      <div className="flex items-center gap-3 border-b border-line bg-mart p-3">
        <span className="grid h-11 w-11 place-items-center rounded-xl bg-white text-2xl">🧺</span>
        <div className="flex-1">
          <div className="text-[15px] font-extrabold">Supplies & extras</div>
          <div className="text-xs text-ink-3">Instamart · arrives in ~10 mins</div>
        </div>
        <div className="text-[15px] font-extrabold">{inr(lines.reduce((s, l) => s + l.total, 0))}</div>
      </div>
      {lines.length > 0 ? (
        <ul className="divide-y divide-line px-3">
          {lines.map((l) => (
            <InstamartRow key={l.productId} line={l} busy={busy} run={run} onChange={() => onChange(l)} />
          ))}
        </ul>
      ) : (
        <div className="px-3 py-3 text-[12px] text-ink-3">Nothing from Instamart yet. Add plates, ice, snacks or anything else.</div>
      )}
      <button disabled={busy} onClick={onAdd} className="w-full border-t border-line py-2.5 text-[13px] font-extrabold text-brand">
        + Add from Instamart
      </button>
    </section>
  );
}

const IM_IDEAS = ["Ice", "Paper plates", "Bowls", "Water", "Chips", "Namkeen", "Cake", "Garbage bags", "Wet wipes"];

/** Search Instamart to add an item, or to change one already in the order. */
function InstamartSheet({
  line,
  headcount,
  onClose,
  onPick,
}: {
  line?: SuppliesLine;
  headcount: number;
  onClose: () => void;
  onPick: (op: MenuOp) => void;
}) {
  const start = line ? line.name.split(",")[0].replace(/\b(soft drink|fruit drink)\b/i, "").trim() || line.name : "";
  const [q, setQ] = useState(start);
  const [results, setResults] = useState<Product[] | null>(null);
  useEffect(() => {
    let live = true;
    if (!q.trim()) {
      setResults([]);
      return;
    }
    setResults(null);
    const t = setTimeout(() => {
      fetch(`/api/instamart/search?q=${encodeURIComponent(q.trim())}`)
        .then((r) => r.json())
        .then((d) => live && setResults(d.products ?? []))
        .catch(() => live && setResults([]));
    }, 300);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [q]);
  const others = (results ?? []).filter((p) => p.id !== line?.productId);
  return (
    <Sheet title={line ? `Change ${line.name}` : "Add from Instamart"} onClose={onClose} tall>
      {line && (
        <div className="mb-3 rounded-2xl bg-veg/5 p-3 ring-1 ring-veg/40">
          <div className="text-[11px] font-bold uppercase tracking-wide text-veg">Now in the order</div>
          <div className="mt-0.5 text-[13px]">
            <span className="font-bold">
              {line.emoji} {line.name}
            </span>
            <span className="text-[11px] text-ink-3">
              {" "}
              · {line.qty} × {line.packLabel} · {inr(line.total)}
            </span>
          </div>
        </div>
      )}
      <form onSubmit={(e) => e.preventDefault()} className="mb-2">
        <input
          autoFocus
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Search Instamart: ice, cups, chips…"
          className="w-full rounded-xl bg-[#f2f2f7] px-3 py-2.5 text-[14px] outline-none"
        />
      </form>
      {!line && (
        <div className="no-scrollbar -mx-4 mb-3 flex gap-2 overflow-x-auto px-4">
          {IM_IDEAS.map((i) => (
            <button
              key={i}
              onClick={() => setQ(i)}
              className={`shrink-0 rounded-full px-3 py-1.5 text-[12px] font-bold ring-1 ${
                q === i ? "bg-ink text-white ring-ink" : "bg-white text-ink-2 ring-line"
              }`}
            >
              {i}
            </button>
          ))}
        </div>
      )}
      <div className="mb-1.5 text-[12px] font-bold text-ink-3">
        {line ? "Tap one to use it instead · price change shown for the whole order" : "Tap one to add it · plates, cups and drinks are sized for your headcount"}
      </div>
      {results === null && <div className="animate-pulse py-6 text-center text-[13px] text-ink-3">Searching Instamart…</div>}
      {results !== null && q.trim() && others.length === 0 && (
        <div className="py-6 text-center text-[13px] text-ink-3">Nothing found for “{q.trim()}”. Try another word.</div>
      )}
      <div className="space-y-2">
        {others.map((p) => {
          // Same sizing as the server: a change keeps the servings, an addition covers the headcount.
          const packs = line
            ? line.unitsPerPack && p.perPerson > 0
              ? Math.max(1, Math.ceil((line.qty * line.unitsPerPack) / p.unitsPerPack))
              : line.qty
            : p.perPerson > 0
              ? Math.max(1, Math.ceil((headcount * p.perPerson) / p.unitsPerPack))
              : 1;
          const delta = line ? packs * p.price - line.total : 0;
          return (
            <button
              key={p.id}
              onClick={() => onPick(line ? { op: "im_replace", productId: line.productId, product: p } : { op: "im_add", product: p })}
              className="flex w-full items-center gap-3 rounded-2xl bg-white p-3 text-left ring-1 ring-line active:bg-brand-soft"
            >
              <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-mart text-xl">{p.emoji}</span>
              <div className="min-w-0 flex-1">
                <div className="text-[13px] font-bold leading-snug">{p.name}</div>
                <div className="mt-0.5 text-[11px] text-ink-3">
                  {p.packLabel} · ₹{p.price} a pack
                </div>
                <div className="text-[11px] text-ink-3">
                  {packs} pack{packs > 1 ? "s" : ""}
                  {p.perPerson > 0 && !line ? ` for ${headcount} people` : ""} · {inr(packs * p.price)}
                </div>
              </div>
              <div className="shrink-0 text-right">
                {line ? (
                  <span className={`text-[13px] font-extrabold ${delta > 0 ? "text-warn" : "text-veg"}`}>
                    {delta > 0 ? "+" : delta < 0 ? "−" : "±"}
                    {inr(Math.abs(delta))}
                  </span>
                ) : (
                  <span className="rounded-lg bg-white px-2.5 py-1 text-[12px] font-extrabold text-veg ring-1 ring-line">ADD</span>
                )}
              </div>
            </button>
          );
        })}
      </div>
    </Sheet>
  );
}

/** Where it comes from: one order per restaurant, plus Instamart, with fees. */
function Orders({ plan }: { plan: Plan }) {
  return (
    <section className="rounded-3xl bg-white p-4">
      <div className="text-[14px] font-extrabold">
        {plan.orders.length + (plan.supplies ? 1 : 0)} deliveries, all arriving before the event
      </div>
      <ul className="mt-2 space-y-2.5">
        {plan.orders.map((o) => (
          <li key={o.restaurantId} className="flex items-center gap-3">
            <DishTile emoji={o.emoji} hue={o.hue} imageUrl={o.imageUrl} className="h-9 w-9 rounded-lg [&>span]:text-lg" />
            <div className="min-w-0 flex-1">
              <div className="truncate text-[13px] font-bold">{o.restaurantName}</div>
              <div className="text-[11px] text-ink-3">
                items {inr(o.itemTotal)} · delivery {inr(o.deliveryFee)} · fee {inr(o.platformFee)} · GST {inr(o.gst)}
              </div>
            </div>
            <div className="text-[13px] font-extrabold">{inr(o.total)}</div>
          </li>
        ))}
        {plan.supplies && (
          <li className="flex items-center gap-3">
            <span className="grid h-9 w-9 place-items-center rounded-lg bg-mart text-lg">🛒</span>
            <div className="min-w-0 flex-1">
              <div className="text-[13px] font-bold">Instamart{plan.supplies.lines.some((l) => l.course === "drink") ? ": drinks & supplies" : ""}</div>
              <div className="text-[11px] text-ink-3">
                items {inr(plan.supplies.itemTotal)} · handling {inr(plan.supplies.handlingFee)}
              </div>
            </div>
            <div className="text-[13px] font-extrabold">{inr(plan.supplies.total)}</div>
          </li>
        )}
      </ul>
      {plan.notes.length > 0 && (
        <ul className="mt-3 space-y-0.5 border-t border-line pt-2 text-[11px] text-ink-3">
          {plan.notes.map((n) => (
            <li key={n}>• {n}</li>
          ))}
        </ul>
      )}
    </section>
  );
}
