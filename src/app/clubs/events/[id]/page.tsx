"use client";

import Link from "next/link";
import { use, useCallback, useEffect, useState } from "react";
import { inr, Screen, TopBar, niceDate } from "@/components/ui";
import { EventNotFound } from "@/components/event-not-found";

interface EventData {
  id: string;
  event: { clubName: string; name: string; date: string; time: string; venue: string; headcount: number };
  orders: { orderId: string; domain: "food" | "im"; name: string; total: number }[];
  plan: { total: number };
  creditUsed: number;
  paid: number;
}
interface Status {
  orderId: string;
  status: string;
  eta: string;
  progress: number;
}
interface Signups {
  count: number;
  earned: number;
  credit: number;
  recent: { name: string }[];
}

const LABEL: Record<string, string> = {
  ORDER_PLACED: "Order placed",
  PREPARING: "Preparing",
  PACKED: "Packed",
  OUT_FOR_DELIVERY: "Out for delivery",
  DELIVERED: "Delivered",
};

export default function EventPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const [ev, setEv] = useState<EventData | null>(null);
  const [missing, setMissing] = useState(false);
  const [statuses, setStatuses] = useState<Status[]>([]);
  const [signups, setSignups] = useState<Signups | null>(null);
  const [adding, setAdding] = useState(false);

  useEffect(() => {
    fetch(`/api/events/${id}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => (d?.event ? setEv(d) : setMissing(true)))
      .catch(() => setMissing(true));
  }, [id]);

  // Order tracking: every 10 s, as Swiggy's docs ask.
  useEffect(() => {
    const load = () => fetch(`/api/orders/track?event=${id}`).then((r) => r.json()).then((d) => setStatuses(d.statuses ?? []));
    load();
    const t = setInterval(load, 10000);
    return () => clearInterval(t);
  }, [id]);

  // Sign-ups and credit: live while the QR is on screen.
  const loadSignups = useCallback(() => fetch(`/api/events/${id}/signup`).then((r) => r.json()).then(setSignups), [id]);
  useEffect(() => {
    loadSignups();
    const t = setInterval(loadSignups, 2000);
    return () => clearInterval(t);
  }, [loadSignups]);

  if (missing) return <EventNotFound />;
  if (!ev) return null;
  const joinUrl = typeof window !== "undefined" ? `${window.location.origin}/join/${id}` : "";

  return (
    <>
      <TopBar title={ev.event.name} subtitle={`${ev.event.clubName} · ${niceDate(ev.event.date)} · ${ev.event.venue}`} back="/clubs" />
      <Screen className="bg-[#f2f2f7] pb-6">
        <section className="mx-3 mt-3 rounded-3xl bg-white p-4">
          <div className="flex items-baseline justify-between">
            <h2 className="text-xs font-extrabold uppercase tracking-wider text-ink-3">Orders</h2>
            <span className="text-xs text-ink-3">updates every 10 s</span>
          </div>
          <ul className="mt-2 space-y-3">
            {ev.orders.map((o) => {
              const s = statuses.find((x) => x.orderId === o.orderId);
              const pct = s?.progress ?? 0;
              return (
                <li key={o.orderId}>
                  <div className="flex items-center justify-between text-[13px]">
                    <span className="font-bold">
                      {o.domain === "im" ? "🧺 " : "🍽️ "}
                      {o.name}
                    </span>
                    <span className="font-semibold text-veg">{s ? LABEL[s.status] ?? s.status : "…"}</span>
                  </div>
                  <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-line">
                    <div className="h-full rounded-full bg-veg transition-all duration-700" style={{ width: `${pct}%` }} />
                  </div>
                  <div className="mt-0.5 flex justify-between text-[11px] text-ink-3">
                    <span>#{o.orderId}</span>
                    <span>{s?.eta}</span>
                  </div>
                </li>
              );
            })}
          </ul>
        </section>

        <section className="mx-3 mt-3 overflow-hidden rounded-3xl bg-white">
          <div className="bg-gradient-to-r from-brand to-[#ff7a2f] px-4 py-3 text-white">
            <div className="text-[11px] font-bold uppercase tracking-wider text-white/85">Earn Swiggy credit</div>
            <div className="text-lg font-extrabold leading-tight">Attendees scan, join Student Rewards, your club earns</div>
          </div>
          <div className="flex items-center gap-4 p-4">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={`/api/events/${id}/qr`} alt="Event QR code" className="h-36 w-36 rounded-xl ring-1 ring-line" />
            <div className="flex-1">
              <div className="text-3xl font-black">{signups?.count ?? 0}</div>
              <div className="text-xs text-ink-3">sign-ups at this event</div>
              <div className="mt-2 text-xl font-extrabold text-veg">+{inr(signups?.earned ?? 0)}</div>
              <div className="text-xs text-ink-3">credit earned · balance {inr(signups?.credit ?? 0)}</div>
            </div>
          </div>
          {signups && signups.recent.length > 0 && (
            <div className="border-t border-line px-4 py-2 text-xs text-ink-3">
              Latest: {signups.recent.map((r) => r.name).join(", ")}
            </div>
          )}
          <div className="flex gap-2 border-t border-line p-3">
            <a href={joinUrl} target="_blank" className="flex-1 rounded-xl bg-[#f2f2f7] py-2 text-center text-[13px] font-bold">
              Open attendee page
            </a>
            {process.env.NODE_ENV !== "production" && (
            <button
              disabled={adding}
              onClick={async () => {
                setAdding(true);
                await fetch(`/api/events/${id}/signup/demo`, { method: "POST" });
                await loadSignups();
                setAdding(false);
              }}
              className="flex-1 rounded-xl bg-[#f2f2f7] py-2 text-[13px] font-bold text-ink-2 disabled:opacity-50"
            >
              Demo: 5 scans
            </button>
            )}
          </div>
        </section>

        <section className="mx-3 mt-3 rounded-3xl bg-white p-4">
          <div className="flex items-center justify-between text-[13px]">
            <span className="text-ink-2">Total of {ev.orders.length} orders</span>
            <span>{inr(ev.plan.total)}</span>
          </div>
          {ev.creditUsed > 0 && (
            <div className="flex items-center justify-between text-[13px] text-veg">
              <span>Club credit used</span>
              <span>− {inr(ev.creditUsed)}</span>
            </div>
          )}
          <div className="mt-1 flex items-center justify-between text-[15px] font-extrabold">
            <span>Paid by club</span>
            <span>{inr(ev.paid)}</span>
          </div>
          <Link
            href={`/clubs/events/${id}/bill`}
            className="mt-3 block rounded-2xl bg-ink py-3 text-center text-[15px] font-extrabold text-white"
          >
            🧾 Reimbursement bill
          </Link>
        </section>
      </Screen>
    </>
  );
}
