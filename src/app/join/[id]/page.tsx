"use client";

import { use, useEffect, useState } from "react";
import { inr, Screen } from "@/components/ui";

/** F6 attendee page: the Student Rewards sign-up is simulated in the prototype. */
export default function Join({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const [ev, setEv] = useState<{ event: { clubName: string; name: string } } | null>(null);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [state, setState] = useState<"form" | "sending" | "added" | "already" | "error">("form");
  const [msg, setMsg] = useState("");
  const [missing, setMissing] = useState(false);

  useEffect(() => {
    fetch(`/api/events/${id}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => (d?.event ? setEv(d) : setMissing(true)))
      .catch(() => setMissing(true));
  }, [id]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setState("sending");
    const res = await fetch(`/api/events/${id}/signup`, { method: "POST", body: JSON.stringify({ name, email }) });
    const data = await res.json();
    if (!res.ok) {
      setMsg(data.error);
      setState("error");
      return;
    }
    setState(data.added ? "added" : "already");
  }

  const club = ev?.event.clubName ?? "your club";
  return (
    <Screen className="bg-gradient-to-b from-[#ff5200] to-[#ff8a3d] p-5 text-white">
      <div className="mt-6 text-sm font-bold uppercase tracking-[0.2em] text-white/80">Swiggy Student Rewards</div>
      <h1 className="mt-2 text-3xl font-black leading-tight">Join and help {club} earn food credit</h1>
      <p className="mt-2 text-[15px] text-white/90">
        At {ev?.event.name ?? "this event"}. Every new member adds {inr(50)} of Swiggy credit to the club&apos;s next event order.
      </p>

      <div className="mt-6 rounded-3xl bg-white p-5 text-ink">
        {missing ? (
          <p className="py-4 text-center text-[15px] text-ink-2">This QR link isn&apos;t valid. Ask the organiser to show the event QR again.</p>
        ) : state === "added" || state === "already" ? (
          <div className="py-4 text-center">
            <div className="text-5xl">{state === "added" ? "🎉" : "👋"}</div>
            <div className="mt-3 text-xl font-extrabold">{state === "added" ? "You're in!" : "You're already a member"}</div>
            <p className="mt-1 text-[14px] text-ink-3">
              {state === "added"
                ? `${club} just earned ${inr(50)} of Swiggy credit.`
                : `Each student counts once per club per term, so ${club} already has your credit.`}
            </p>
          </div>
        ) : (
          <form onSubmit={submit} className="space-y-3">
            <input
              required
              placeholder="Your name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full rounded-xl border border-line px-3 py-3 text-[15px] outline-none focus:border-brand"
            />
            <input
              required
              type="email"
              placeholder="College email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="w-full rounded-xl border border-line px-3 py-3 text-[15px] outline-none focus:border-brand"
            />
            {state === "error" && <div className="text-[13px] text-warn">{msg}</div>}
            <button disabled={state === "sending"} className="w-full rounded-xl bg-brand py-3.5 text-[15px] font-extrabold text-white">
              {state === "sending" ? "Joining…" : "Join Student Rewards"}
            </button>
            <p className="text-center text-[11px] text-ink-3">Prototype: sign-up is simulated; college email is verified in the real flow.</p>
          </form>
        )}
      </div>
    </Screen>
  );
}
