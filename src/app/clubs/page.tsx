"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { BottomNav, inr, Screen, niceDate } from "@/components/ui";

interface ClubData {
  club: { name: string; credit: number; earned: number };
  creditPerSignup: number;
  events: { id: string; name: string; date: string; headcount: number; paid: number; creditUsed: number; orders: number; signups: number; reimbursed: boolean }[];
}

/** F7 club home: credit, events and bills. */
export default function ClubHome() {
  const [d, setD] = useState<ClubData | null>(null);
  useEffect(() => {
    fetch("/api/club").then((r) => r.json()).then(setD);
  }, []);

  return (
    <>
      <Screen className="bg-[#f2f2f7]">
        <section className="rounded-b-[28px] bg-gradient-to-b from-forest to-forest-2 px-4 pb-6 pt-5 text-white">
          <div className="text-xs font-bold uppercase tracking-wider text-white/70">Swiggy for Clubs</div>
          <div className="text-2xl font-extrabold">{d?.club.name ?? "Your club"}</div>
          <div className="mt-4 grid grid-cols-3 gap-2">
            <Stat label="Club credit" value={inr(d?.club.credit ?? 0)} />
            <Stat label="Earned this term" value={inr(d?.club.earned ?? 0)} />
            <Stat label="Events" value={String(d?.events.length ?? 0)} />
          </div>
        </section>
        <div className="p-4">
          <Link href="/clubs/new" className="block rounded-2xl bg-brand py-3.5 text-center text-[15px] font-extrabold text-white">
            + Plan event food
          </Link>
          <h2 className="mt-5 text-xs font-extrabold uppercase tracking-wider text-ink-3">Events</h2>
          {d && d.events.length === 0 && <p className="mt-2 text-[13px] text-ink-3">No events yet. Your orders, bills and credit show here.</p>}
          <ul className="mt-2 space-y-2">
            {d?.events.map((e) => (
              <li key={e.id} className="rounded-3xl bg-white p-4">
                <Link href={`/clubs/events/${e.id}`} className="block">
                  <div className="flex items-baseline justify-between">
                    <span className="text-[15px] font-extrabold">{e.name}</span>
                    <span className="text-[15px] font-extrabold">{inr(e.paid)}</span>
                  </div>
                  <div className="text-xs text-ink-3">
                    {niceDate(e.date)} · {e.headcount} people · {e.orders} orders · {e.signups} sign-up{e.signups === 1 ? "" : "s"}
                    {e.creditUsed > 0 && ` · ${inr(e.creditUsed)} credit used`}
                  </div>
                </Link>
                <Link href={`/clubs/events/${e.id}/bill`} className="mt-2 inline-block text-[13px] font-bold text-brand">
                  🧾 Bill and reimbursement{e.reimbursed ? " · sent" : ""}
                </Link>
              </li>
            ))}
          </ul>
          <p className="mt-4 text-center text-[11px] text-ink-3">
            {inr(d?.creditPerSignup ?? 50)} credit per new Student Rewards member, once per student per term.
          </p>
        </div>
      </Screen>
      <BottomNav active="clubs" />
    </>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-2xl bg-white/10 p-3">
      <div className="text-[11px] text-white/70">{label}</div>
      <div className="text-lg font-extrabold">{value}</div>
    </div>
  );
}
