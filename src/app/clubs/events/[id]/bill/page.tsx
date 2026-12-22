"use client";

import { use, useEffect, useState } from "react";
import { inr, Screen, TopBar, niceDate } from "@/components/ui";
import { EventNotFound } from "@/components/event-not-found";
import { REIMBURSE_STEPS, reimburseStep } from "@/lib/reimbursement";
import type { Plan } from "@/lib/types";
import { instamartLabel } from "@/lib/planner";

interface EventData {
  id: string;
  event: { clubName: string; name: string; date: string; venue: string; headcount: number };
  plan: Plan;
  orders: { orderId: string; domain: "food" | "im"; name: string; total: number }[];
  creditUsed: number;
  paid: number;
  reimbursement?: { to: string; submittedAt: number };
}

/** In-app reimbursement bill and a simulated "send for reimbursement" flow. */
export default function BillPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const [ev, setEv] = useState<EventData | null>(null);
  const [missing, setMissing] = useState(false);
  const [to, setTo] = useState("faculty.coordinator@college.edu");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    fetch(`/api/events/${id}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => (d?.event ? setEv(d) : setMissing(true)))
      .catch(() => setMissing(true));
  }, [id]);
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);

  if (missing) return <EventNotFound />;
  if (!ev) return null;
  const { plan } = ev;
  const ids = new Map(ev.orders.map((o) => [o.name, o.orderId]));
  const step = ev.reimbursement ? reimburseStep(ev.reimbursement.submittedAt, now) : -1;

  async function send() {
    setSending(true);
    setError("");
    const res = await fetch(`/api/events/${id}/reimburse`, { method: "POST", body: JSON.stringify({ to }) });
    const data = await res.json();
    if (res.ok) setEv(data);
    else setError(data.error);
    setSending(false);
  }

  return (
    <>
      <TopBar title="Reimbursement bill" subtitle={`${ev.event.clubName} · ${ev.event.name}`} back={`/clubs/events/${id}`} />
      <Screen className="bg-[#f2f2f7] pb-6">
        <section className="mx-3 mt-3 rounded-3xl bg-white p-4 text-[13px]">
          <div className="flex items-baseline justify-between">
            <span className="text-xs font-extrabold uppercase tracking-wider text-brand">Event food bill</span>
            <span className="text-[11px] text-ink-3">SFC-{ev.id.toUpperCase()}</span>
          </div>
          <div className="mt-1 text-[15px] font-extrabold">
            {ev.event.name} · {ev.event.headcount} people
          </div>
          <div className="text-xs text-ink-3">
            {niceDate(ev.event.date)} · {ev.event.venue}
          </div>

          <ul className="mt-3 divide-y divide-dashed divide-line">
            {plan.orders.map((o) => (
              <li key={o.restaurantId} className="py-2">
                <div className="flex justify-between font-bold">
                  <span>{o.restaurantName}</span>
                  <span>{inr(o.total)}</span>
                </div>
                <div className="text-xs text-ink-3">
                  {o.lines.map((l) => `${l.qty}× ${l.name}`).join(" · ")}
                </div>
                <div className="text-[11px] text-ink-3">
                  Order #{ids.get(o.restaurantName)} · incl. delivery {inr(o.deliveryFee)}, fees and GST
                </div>
              </li>
            ))}
            {plan.supplies && (
              <li className="py-2">
                <div className="flex justify-between font-bold">
                  <span>{instamartLabel(plan)}</span>
                  <span>{inr(plan.supplies.total)}</span>
                </div>
                <div className="text-xs text-ink-3">{plan.supplies.lines.map((l) => `${l.qty}× ${l.name}`).join(" · ")}</div>
                <div className="text-[11px] text-ink-3">Order #{ev.orders.find((o) => o.domain === "im")?.orderId}</div>
              </li>
            )}
          </ul>
          <div className="mt-1 space-y-0.5 border-t border-line pt-2">
            <div className="flex justify-between text-ink-2">
              <span>Total of {ev.orders.length} orders</span>
              <span>{inr(plan.total)}</span>
            </div>
            {ev.creditUsed > 0 && (
              <div className="flex justify-between text-veg">
                <span>Swiggy club credit</span>
                <span>− {inr(ev.creditUsed)}</span>
              </div>
            )}
            <div className="flex justify-between text-[15px] font-extrabold">
              <span>To reimburse</span>
              <span>{inr(ev.paid)}</span>
            </div>
            <div className="text-right text-[11px] text-ink-3">{inr(Math.round(ev.paid / ev.event.headcount))} per head</div>
          </div>
          <a
            href={`/api/events/${id}/bill`}
            target="_blank"
            className="mt-3 block rounded-xl bg-[#f2f2f7] py-2.5 text-center text-[13px] font-bold"
          >
            📄 Open PDF (with sign-off lines)
          </a>
        </section>

        <section className="mx-3 mt-3 rounded-3xl bg-white p-4">
          <div className="text-xs font-extrabold uppercase tracking-wider text-ink-3">Reimbursement</div>
          {!ev.reimbursement ? (
            <>
              <label className="mt-2 block text-[13px] text-ink-2">Send to</label>
              <input
                value={to}
                onChange={(e) => setTo(e.target.value)}
                className="mt-1 w-full rounded-xl border border-line px-3 py-2.5 text-[14px] outline-none focus:border-brand"
              />
              {error && <div className="mt-1 text-[12px] text-warn">{error}</div>}
              <button
                onClick={send}
                disabled={sending}
                className="mt-3 w-full rounded-2xl bg-brand py-3 text-[15px] font-extrabold text-white disabled:opacity-60"
              >
                {sending ? "Sending…" : `Send for reimbursement · ${inr(ev.paid)}`}
              </button>
            </>
          ) : (
            <ol className="mt-3 space-y-3">
              {REIMBURSE_STEPS.map((s, i) => {
                const done = i <= step;
                return (
                  <li key={s.label} className="flex items-center gap-3 text-[13px]">
                    <span
                      className={`grid h-6 w-6 shrink-0 place-items-center rounded-full text-[11px] font-bold ${
                        done ? "bg-veg text-white" : "bg-line text-ink-3"
                      }`}
                    >
                      {done ? "✓" : i + 1}
                    </span>
                    <span className={done ? "font-semibold" : "text-ink-3"}>
                      {s.label}
                      {i === 0 && <span className="block text-[11px] font-normal text-ink-3">{ev.reimbursement!.to}</span>}
                      {i === REIMBURSE_STEPS.length - 1 && done && (
                        <span className="block text-[11px] font-normal text-veg">{inr(ev.paid)} credited</span>
                      )}
                    </span>
                  </li>
                );
              })}
            </ol>
          )}
          <p className="mt-3 text-center text-[11px] text-ink-3">Prototype: the reimbursement approval is simulated.</p>
        </section>
      </Screen>
    </>
  );
}
