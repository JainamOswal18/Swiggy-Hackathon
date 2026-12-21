"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Stepper } from "@/components/stepper";
import { DietMark, inr, Screen, TopBar } from "@/components/ui";
import { clearMenu, loadEvent, NEW_EVENT, saveEvent } from "@/lib/event-store";
import type { DietGroup, EventInput } from "@/lib/types";

const GROUPS: { id: DietGroup; label: string; veg: boolean; hint?: string }[] = [
  { id: "veg", label: "Veg", veg: true, hint: "The rest of the headcount" },
  { id: "nonveg", label: "Non-veg", veg: false, hint: "Chicken or egg: we ask next" },
  { id: "jain", label: "Jain", veg: true, hint: "No onion, garlic or root veg" },
];

export default function CreateEvent() {
  const router = useRouter();
  const [ev, setEv] = useState<EventInput>(NEW_EVENT);
  const [scenes, setScenes] = useState(false);
  const [imported, setImported] = useState(0);
  const [jainOpen, setJainOpen] = useState(false);
  useEffect(() => {
    const saved = loadEvent();
    if (saved) setEv(saved);
  }, []);

  const split = ev.diet.veg + ev.diet.jain + ev.diet.nonveg;
  const valid = ev.headcount > 0 && ev.budgetPerHead > 0 && split === ev.headcount && ev.name.trim() !== "" && ev.venue.trim() !== "";

  const set = <K extends keyof EventInput>(k: K, v: EventInput[K]) => setEv((e) => ({ ...e, [k]: v }));

  /** Changing headcount keeps Jain and non-veg counts and puts the rest in veg */
  const setHeadcount = (n: number) =>
    setEv((e) => {
      const fixed = e.diet.jain + e.diet.nonveg;
      return n >= fixed ? { ...e, headcount: n, diet: { ...e.diet, veg: n - fixed } } : { ...e, headcount: n };
    });

  const setGroup = (g: DietGroup, n: number) =>
    setEv((e) => {
      const diet = { ...e.diet, [g]: Math.max(0, n) };
      if (g !== "veg") diet.veg = Math.max(0, e.headcount - diet.jain - diet.nonveg);
      return { ...e, diet };
    });

  return (
    <>
      <TopBar title="Plan event food" subtitle="Swiggy for Clubs" back="/party" />
      <Screen className="bg-[#f2f2f7] pb-28">
        <button
          onClick={() => setScenes(true)}
          className="mx-3 mt-3 flex w-[calc(100%-1.5rem)] items-center gap-3 rounded-3xl bg-gradient-to-r from-[#2b1055] to-[#7597de] p-4 text-left text-white"
        >
          <span className="text-3xl">🎟️</span>
          <span className="flex-1">
            <span className="block text-[11px] font-bold uppercase tracking-wider text-white/75">Swiggy Scenes</span>
            <span className="block text-[15px] font-extrabold">Import RSVPs from your Scenes event</span>
            <span className="block text-xs text-white/80">Fills headcount and diet split from RSVP answers</span>
          </span>
          <span className="text-xl">›</span>
        </button>
        {imported > 0 && (
          <div className="mx-3 mt-2 rounded-2xl bg-veg/10 px-3 py-2 text-[13px] font-semibold text-veg">
            ✓ Imported {imported} RSVPs from Scenes
          </div>
        )}
        <Card title="Event">
          <Field label="Club">
            <input className={input} value={ev.clubName} onChange={(e) => set("clubName", e.target.value)} />
          </Field>
          <Field label="Event name">
            <input className={input} value={ev.name} onChange={(e) => set("name", e.target.value)} />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Date">
              <input type="date" className={input} value={ev.date} onChange={(e) => set("date", e.target.value)} />
            </Field>
            <Field label="Food by">
              <input type="time" className={input} value={ev.time} onChange={(e) => set("time", e.target.value)} />
            </Field>
          </div>
          <Field label="Venue">
            <input className={input} value={ev.venue} onChange={(e) => set("venue", e.target.value)} />
          </Field>
        </Card>

        <Card title="People and budget">
          <div className="grid grid-cols-2 gap-3">
            <Field label="Headcount">
              <Stepper value={ev.headcount} step={5} onChange={setHeadcount} />
            </Field>
            <Field label="Budget per head">
              <Stepper value={ev.budgetPerHead} step={5} prefix="₹" onChange={(n) => set("budgetPerHead", n)} />
            </Field>
          </div>
          <div className="mt-1 rounded-xl bg-brand-soft px-3 py-2 text-[13px]">
            Total budget <span className="font-extrabold">{inr(ev.headcount * ev.budgetPerHead)}</span>, including delivery,
            taxes and supplies
          </div>
        </Card>

        <Card title="Diet split">
          {GROUPS.filter((g) => g.id !== "jain" || jainOpen || ev.diet.jain > 0).map((g) => (
            <div key={g.id} className="flex items-center justify-between py-1.5">
              <div className="flex items-center gap-2">
                <DietMark veg={g.veg} />
                <div>
                  <div className="text-[15px] font-bold">{g.label}</div>
                  {g.hint && <div className="text-xs text-ink-3">{g.hint}</div>}
                </div>
              </div>
              {g.id === "veg" ? (
                <span className="w-[132px] text-center text-lg font-extrabold">{ev.diet.veg}</span>
              ) : (
                <Stepper value={ev.diet[g.id]} step={1} onChange={(n) => setGroup(g.id, n)} />
              )}
            </div>
          ))}
          {!jainOpen && ev.diet.jain === 0 && (
            <button onClick={() => setJainOpen(true)} className="text-[13px] font-bold text-brand">
              + Any Jain guests? (optional)
            </button>
          )}
          {split !== ev.headcount && (
            <div className="mt-2 rounded-xl bg-warn-soft px-3 py-2 text-[13px] text-warn">
              The split adds up to {split}, not {ev.headcount}.
            </div>
          )}
        </Card>

        <Card title="Supplies from Instamart">
          <label className="flex items-center justify-between gap-3">
            <span className="text-[13px] text-ink-2">Add plates, cups, spoons, napkins and water for {ev.headcount} people</span>
            <input
              type="checkbox"
              className="h-5 w-5 accent-[#ff5200]"
              checked={ev.supplies}
              onChange={(e) => set("supplies", e.target.checked)}
            />
          </label>
        </Card>
      </Screen>
      {scenes && (
        <ScenesSheet
          onClose={() => setScenes(false)}
          onImport={(r) => {
            setEv((e) => ({ ...e, name: r.name, date: r.date, time: r.time, venue: r.venue, headcount: r.going, diet: r.diet }));
            setImported(r.going);
            setScenes(false);
          }}
        />
      )}
      <div className="absolute inset-x-0 bottom-0 border-t border-line bg-white p-3">
        <button
          disabled={!valid}
          onClick={() => {
            const prev = loadEvent();
            // Changing who's coming or the budget restarts the menu chat.
            if (!prev || JSON.stringify(prev) !== JSON.stringify(ev)) clearMenu();
            saveEvent(ev);
            router.push("/clubs/menu");
          }}
          className="w-full rounded-2xl bg-brand py-3.5 text-[15px] font-extrabold text-white disabled:opacity-40"
        >
          Next: what should we serve? ›
        </button>
      </div>
    </>
  );
}

const input =
  "w-full rounded-xl border border-line bg-white px-3 py-2.5 text-[15px] outline-none focus:border-brand";

function Card({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="mx-3 mt-3 rounded-3xl bg-white p-4">
      <h2 className="mb-2 text-xs font-extrabold uppercase tracking-wider text-ink-3">{title}</h2>
      <div className="space-y-3">{children}</div>
    </section>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1 block text-xs font-semibold text-ink-3">{label}</span>
      {children}
    </label>
  );
}

/** F9 (P2): simulated Swiggy Scenes import until Scenes MCP access is granted. */
const SCENES_EVENTS = [
  {
    id: "sc-1",
    name: "Hack Night 2.0",
    date: "2026-12-22",
    time: "18:30",
    venue: "Seminar Hall, Shivajinagar, Pune",
    going: 60,
    diet: { veg: 32, jain: 0, nonveg: 28 },
  },
  {
    id: "sc-2",
    name: "Design Jam: Winter Edition",
    date: "2027-01-09",
    time: "13:00",
    venue: "Studio 3, Deccan, Pune",
    going: 42,
    diet: { veg: 22, jain: 0, nonveg: 20 },
  },
];

function ScenesSheet({ onClose, onImport }: { onClose: () => void; onImport: (e: (typeof SCENES_EVENTS)[number]) => void }) {
  return (
    <div className="absolute inset-0 z-20 flex flex-col justify-end bg-black/40" onClick={onClose}>
      <div className="rounded-t-[28px] bg-white p-4 pb-6" onClick={(e) => e.stopPropagation()}>
        <div className="mx-auto mb-3 h-1 w-10 rounded-full bg-line" />
        <div className="text-[11px] font-bold uppercase tracking-wider text-ink-3">Your events on Swiggy Scenes</div>
        <div className="mt-3 space-y-2">
          {SCENES_EVENTS.map((s) => (
            <button key={s.id} onClick={() => onImport(s)} className="block w-full rounded-2xl p-3 text-left ring-1 ring-line hover:bg-[#f7f7fa]">
              <div className="flex items-baseline justify-between">
                <span className="text-[15px] font-extrabold">{s.name}</span>
                <span className="text-[13px] font-bold text-veg">{s.going} going</span>
              </div>
              <div className="text-xs text-ink-3">
                {s.date} · {s.time} · {s.venue}
              </div>
              <div className="mt-1 text-xs text-ink-2">
                RSVP diet answers: {s.diet.veg} veg · {s.diet.nonveg} non-veg
                {s.diet.jain > 0 && ` · ${s.diet.jain} Jain`}
              </div>
            </button>
          ))}
        </div>
        <p className="mt-3 text-center text-[11px] text-ink-3">Prototype: Scenes data is simulated until Scenes MCP access is granted.</p>
      </div>
    </div>
  );
}
