"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { Bubble, Typing } from "@/components/chat";
import { DishList } from "@/components/dish-list";
import { inr, Screen, TopBar } from "@/components/ui";
import Link from "next/link";
import { DEFAULT_EVENT, loadEvent, loadIntake, loadMenu, saveIntake, saveMenu, type ChatMessage } from "@/lib/event-store";
import { applyAnswer, applyDishes, newIntake, nextQuestion, summarise, type Catalog, type Chip, type IntakeState } from "@/lib/menu/intake";
import type { DietGroup, DishPick, EventInput } from "@/lib/types";

/**
 * "What should we serve?": questions one at a time, with tap-to-answer
 * chips and a text box. Typed answers go through Gemini and can answer
 * several questions at once; follow-ups depend on what restaurants near
 * the venue actually serve. Food answers show real dishes to tick.
 */
export default function MenuIntake() {
  const router = useRouter();
  const [ev, setEv] = useState<EventInput | null>(null);
  const [cat, setCat] = useState<Catalog | null>(null);
  const [state, setState] = useState<IntakeState>(newIntake);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [asked, setAsked] = useState<string[]>([]);
  const [picked, setPicked] = useState<string[]>([]);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [building, setBuilding] = useState(false);
  const [error, setError] = useState("");
  const [catLoaded, setCatLoaded] = useState(false);
  // Only build automatically right after the last answer, not when coming back to review answers.
  const [answeredNow, setAnsweredNow] = useState(false);
  const [hasMenu, setHasMenu] = useState(false);
  const endRef = useRef<HTMLDivElement>(null);
  const started = useRef(false);

  // Load the event, any saved conversation, and what's on offer near the venue.
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    const e = loadEvent() ?? DEFAULT_EVENT;
    setEv(e);
    setHasMenu(Boolean(loadMenu()));
    const saved = loadIntake();
    if (saved) {
      setState(saved.state);
      setMessages(saved.messages);
      setAsked(saved.asked);
    } else {
      const s = newIntake();
      if (e.note) s.prefs.note = e.note;
      setState(s);
      setMessages([
        {
          role: "bot",
          text: `Hi! Let's plan food for ${e.name || "your event"}: ${e.headcount} people at ${inr(e.budgetPerHead)} a head (${inr(
            e.headcount * e.budgetPerHead,
          )} in all). A few quick questions, then I'll draft a menu from restaurants near ${e.venue.split(",")[0] || "the venue"}.`,
        },
      ]);
    }
    fetch("/api/menu/catalog")
      .then((r) => r.json())
      .then((d) => setCat(d.catalog ?? null))
      .catch(() => setCat(null))
      .finally(() => setCatLoaded(true));
    // Have the menus reviewed by the time the first dish list opens.
    fetch("/api/menu/catalog", { method: "POST", body: JSON.stringify({ note: saved?.state.prefs.note ?? e.note }) }).catch(() => {});
  }, []);

  const q = ev && catLoaded ? nextQuestion(state, ev, cat) : null;

  // Ask each question once, as a new chat bubble.
  useEffect(() => {
    if (!q || asked.includes(q.id) || busy) return;
    setAsked((a) => [...a, q.id]);
    setMessages((m) => [...m, { role: "bot", text: q.text }]);
    setPicked([]);
  }, [q, asked, busy]);

  useEffect(() => {
    if (ev) saveIntake({ state, messages, asked });
  }, [ev, state, messages, asked]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [messages, busy, q?.id, picked]);

  const build = useCallback(
    async (s: IntakeState) => {
      if (!ev) return;
      setBuilding(true);
      setError("");
      setMessages((m) => [...m, { role: "bot", text: `Here's what I have: ${summarise(s.prefs)}. Drafting your menu…` }]);
      try {
        const res = await fetch("/api/menu", { method: "POST", body: JSON.stringify({ event: ev, prefs: s.prefs }) });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error);
        saveMenu({ spec: data.result.spec, result: data.result, chat: [] });
        router.push("/clubs/plan");
      } catch (e) {
        setError(String(e instanceof Error ? e.message : e));
        setBuilding(false);
      }
    },
    [ev, router],
  );

  // All answered: build the first draft.
  useEffect(() => {
    if (ev && catLoaded && !q && answeredNow && !busy && !building && !error) build(state);
  }, [ev, catLoaded, q, answeredNow, busy, building, error, state, build]);

  function startOver() {
    if (!ev) return;
    const s = newIntake();
    if (ev.note) s.prefs.note = ev.note;
    setState(s);
    setAsked([]);
    setAnsweredNow(false);
    setMessages([{ role: "bot", text: `Starting over for ${ev.name || "your event"}.` }]);
  }

  function tap(chip: Chip) {
    if (!q || busy) return;
    if (chip.asText) return send(chip.value);
    if (q.multi) {
      setPicked((p) => (p.includes(chip.value) ? p.filter((x) => x !== chip.value) : [...p, chip.value]));
      return;
    }
    setMessages((m) => [...m, { role: "me", text: chip.label }]);
    setState((s) => applyAnswer(s, q.id, [chip.value]));
    setAnsweredNow(true);
  }

  function done() {
    if (!q || !picked.length) return;
    const labels = q.chips.filter((c) => picked.includes(c.value)).map((c) => c.label);
    setMessages((m) => [...m, { role: "me", text: labels.join(", ") }]);
    setState((s) => applyAnswer(s, q.id, picked));
    setAnsweredNow(true);
  }

  function addDishes(picks: DishPick[], skips: DietGroup[]) {
    const course = q?.dishes;
    if (!course) return;
    setMessages((m) => [...m, { role: "me", text: picks.length ? picks.map((p) => p.name).join(", ") : "Continue without picking" }]);
    setState((s) => applyDishes(s, course, picks, skips));
    setAnsweredNow(true);
  }

  async function send(raw: string) {
    const t = raw.trim();
    if (!t || !ev || busy) return;
    setText("");
    setMessages((m) => [...m, { role: "me", text: t }]);
    setBusy(true);
    try {
      const res = await fetch("/api/intake", { method: "POST", body: JSON.stringify({ event: ev, state, text: t }) });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error);
      setMessages((m) => [...m, { role: "bot", text: data.reply }]);
      setState(data.state);
      setAnsweredNow(true);
    } catch {
      setMessages((m) => [...m, { role: "bot", text: "Sorry, I couldn't read that. Try tapping an option." }]);
    } finally {
      setBusy(false);
    }
  }

  if (!ev) return null;
  return (
    <>
      <TopBar title="What should we serve?" subtitle={`${ev.name} · ${ev.headcount} people · ${inr(ev.budgetPerHead)}/head`} back="/clubs/new"
        right={
          asked.length > 1 ? (
            <button onClick={startOver} className="rounded-full bg-[#f2f2f7] px-3 py-1.5 text-[12px] font-bold text-ink-2">
              Start over
            </button>
          ) : undefined
        }
      />
      <Screen className="bg-[#f2f2f7] px-3 pb-4 pt-3">
        <div className="space-y-2">
          {messages.map((m, i) => (
            <Bubble key={i} m={m} />
          ))}
          {(busy || building || !catLoaded) && <Typing label={!catLoaded ? "Looking at restaurants near the venue…" : building ? "Building your menu…" : undefined} />}
          {error && (
            <div className="rounded-2xl bg-warn-soft p-3 text-[13px] text-warn">
              {error}{" "}
              <button className="font-bold underline" onClick={() => setError("")}>
                Try again
              </button>
            </div>
          )}
        </div>

        {q?.dishes && !busy && !building && <DishList key={q.dishes} ev={ev} prefs={state.prefs} course={q.dishes} onDone={addDishes} />}
        {q && !q.dishes && !busy && !building && (
          <div className="mt-3 flex flex-wrap gap-2 pl-9">
            {q.chips.map((c) => {
              const on = picked.includes(c.value);
              return (
                <button
                  key={c.value}
                  onClick={() => tap(c)}
                  className={`rounded-2xl px-3.5 py-2 text-left text-[13px] font-bold ring-1 transition ${
                    on ? "bg-brand text-white ring-brand" : c.asText ? "bg-white text-ink-2 ring-line" : "bg-white text-brand ring-brand/40"
                  }`}
                >
                  {q.multi && <span className="mr-1">{on ? "✓" : "+"}</span>}
                  {c.label}
                  {c.hint && <span className={`block text-[11px] font-medium ${on ? "text-white/80" : "text-ink-3"}`}>{c.hint}</span>}
                </button>
              );
            })}
            {q.multi && (
              <button
                onClick={done}
                disabled={!picked.length}
                className="rounded-2xl bg-ink px-4 py-2 text-[13px] font-extrabold text-white disabled:opacity-30"
              >
                Done ›
              </button>
            )}
          </div>
        )}
        {catLoaded && !q && !answeredNow && !building && (
          <div className="mt-3 space-y-2 pl-9">
            {hasMenu && (
              <Link href="/clubs/plan" className="block rounded-2xl bg-brand py-3 text-center text-[14px] font-extrabold text-white">
                Back to my menu
              </Link>
            )}
            <button
              onClick={() => build(state)}
              className="block w-full rounded-2xl bg-white py-3 text-center text-[14px] font-extrabold text-brand ring-1 ring-brand/40"
            >
              {hasMenu ? "Rebuild the menu from these answers" : "Build the menu"}
            </button>
            <button onClick={startOver} className="block w-full py-2 text-center text-[13px] font-bold text-ink-3">
              Change my answers
            </button>
          </div>
        )}
        <div ref={endRef} className="h-2" />
      </Screen>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          send(text);
        }}
        className="flex items-center gap-2 border-t border-line bg-white p-3"
      >
        <input
          value={text}
          onChange={(e) => setText(e.target.value)}
          disabled={busy || building || !q}
          placeholder={q?.placeholder ?? "Type an answer, or anything you want…"}
          className="min-w-0 flex-1 rounded-2xl bg-[#f2f2f7] px-4 py-3 text-[14px] outline-none placeholder:text-ink-3 disabled:opacity-50"
        />
        <button
          type="submit"
          disabled={!text.trim() || busy || building}
          aria-label="Send"
          className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl bg-brand text-lg font-bold text-white disabled:opacity-30"
        >
          ↑
        </button>
      </form>
    </>
  );
}
