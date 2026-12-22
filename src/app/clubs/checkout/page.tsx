"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { DishTile, inr, Screen, TopBar } from "@/components/ui";
import { DEFAULT_EVENT, loadEvent, loadPlan } from "@/lib/event-store";
import type { EventInput, Plan } from "@/lib/types";
import { instamartLabel } from "@/lib/planner";

export default function Checkout() {
  const router = useRouter();
  const [ev, setEv] = useState<EventInput | null>(null);
  const [plan, setPlan] = useState<Plan | null>(null);
  const [credit, setCredit] = useState<{ balance: number; cap: number } | null>(null);
  const [useCredit, setUseCredit] = useState(true);
  const [placing, setPlacing] = useState(false);
  // A second tap before React re-renders must not place the orders twice.
  const placingRef = useRef(false);
  const [error, setError] = useState("");

  useEffect(() => {
    setEv(loadEvent() ?? DEFAULT_EVENT);
    setPlan(loadPlan());
    fetch("/api/club")
      .then((r) => r.json())
      .then((d) => setCredit({ balance: d.club.credit, cap: d.capShare }))
      .catch(() => setCredit({ balance: 0, cap: 0.3 }));
  }, []);

  if (!ev) return null;
  if (!plan)
    return (
      <>
        <TopBar title="Checkout" back="/clubs/plan" />
        <Screen className="p-6 text-center text-ink-3">
          No plan chosen yet.{" "}
          <Link href="/clubs/new" className="font-bold text-brand">
            Plan event food
          </Link>
        </Screen>
      </>
    );

  const items = plan.orders.reduce((s, o) => s + o.itemTotal, 0);
  const delivery = plan.orders.reduce((s, o) => s + o.deliveryFee, 0);
  const platform = plan.orders.reduce((s, o) => s + o.platformFee, 0);
  const gst = plan.orders.reduce((s, o) => s + o.gst, 0);
  const creditApplied = credit && useCredit ? Math.min(credit.balance, Math.floor(plan.total * credit.cap)) : 0;
  const toPay = plan.total - creditApplied;
  const cards = [
    ...plan.orders.map((o) => ({ key: o.restaurantId, name: o.restaurantName, emoji: o.emoji, hue: o.hue, imageUrl: o.imageUrl, total: o.total, n: o.lines.reduce((s, l) => s + l.qty, 0) })),
    ...(plan.supplies
      ? [{ key: "im", name: instamartLabel(plan), emoji: "🧺", hue: "#fde7ee", imageUrl: undefined, total: plan.supplies.total, n: plan.supplies.lines.reduce((s, l) => s + l.qty, 0) }]
      : []),
  ];

  async function place() {
    if (placingRef.current) return;
    placingRef.current = true;
    setPlacing(true);
    setError("");
    try {
      const res = await fetch("/api/orders", { method: "POST", body: JSON.stringify({ event: ev, plan, useCredit }) });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error);
      router.push(`/clubs/events/${data.event.id}`);
    } catch (e) {
      setError(String(e instanceof Error ? e.message : e));
      placingRef.current = false;
      setPlacing(false);
    }
  }

  return (
    <>
      <TopBar title="Checkout" subtitle={`${ev.name} · ${ev.venue}`} back="/clubs/plan" />
      <Screen className="bg-[#f2f2f7] pb-32">
        <div className="mx-3 mt-3 rounded-2xl bg-veg/10 px-3 py-2 text-[13px] font-semibold text-veg">
          ✦ One plan, {cards.length} carts, all within {inr(plan.budget)}
        </div>

        <section className="mx-3 mt-3 space-y-2">
          {cards.map((o) => (
            <div key={o.key} className="flex items-center gap-3 rounded-3xl bg-white p-3">
              <DishTile emoji={o.emoji} hue={o.hue} imageUrl={o.imageUrl} className="h-11 w-11 rounded-xl [&>span]:text-2xl" />
              <div className="flex-1">
                <div className="text-[14px] font-extrabold">{o.name}</div>
                <div className="text-xs text-ink-3">
                  {o.n} items · delivers by {ev.time}
                </div>
              </div>
              <div className="text-[14px] font-extrabold">{inr(o.total)}</div>
            </div>
          ))}
        </section>

        {credit && credit.balance > 0 && (
          <label className="mx-3 mt-3 flex items-center gap-3 rounded-3xl bg-white p-4">
            <span className="grid h-10 w-10 place-items-center rounded-full bg-brand-soft text-lg">🎓</span>
            <span className="flex-1 text-[13px]">
              <span className="block font-extrabold">Use club credit</span>
              <span className="text-ink-3">
                {inr(credit.balance)} available · up to {Math.round(credit.cap * 100)}% of this bill
              </span>
            </span>
            <input type="checkbox" className="h-5 w-5 accent-[#ff5200]" checked={useCredit} onChange={(e) => setUseCredit(e.target.checked)} />
          </label>
        )}

        <section className="mx-3 mt-3 rounded-3xl bg-white p-4 text-[13px]">
          <div className="mb-2 text-xs font-extrabold uppercase tracking-wider text-ink-3">Bill details</div>
          <Row label="Food items" value={inr(items)} />
          {plan.supplies && <Row label={instamartLabel(plan)} value={inr(plan.supplies.itemTotal)} />}
          <Row label={`Delivery fees (${plan.orders.length} restaurants)`} value={inr(delivery)} />
          <Row label="Platform fees" value={inr(platform)} />
          {plan.supplies && <Row label="Instamart handling" value={inr(plan.supplies.handlingFee)} />}
          <Row label="GST on food" value={inr(gst)} />
          {creditApplied > 0 && <Row label="Club credit" value={`− ${inr(creditApplied)}`} green />}
          <div className="mt-2 flex justify-between border-t border-dashed border-line pt-2 text-[15px] font-extrabold">
            <span>To pay</span>
            <span>{inr(toPay)}</span>
          </div>
        </section>
        {error && <div className="mx-3 mt-3 rounded-2xl bg-warn-soft p-3 text-[13px] text-warn">{error}</div>}
      </Screen>

      <div className="absolute inset-x-0 bottom-0 border-t border-line bg-white p-3">
        <div className="mb-2 text-center text-[11px] text-ink-3">Sandbox: test orders, no payment taken.</div>
        <button
          onClick={place}
          disabled={placing}
          className="flex w-full items-center justify-between rounded-2xl bg-pay px-4 py-3.5 text-white disabled:opacity-60"
        >
          <span className="text-left text-xs">
            PAY USING
            <br />
            <span className="text-[13px] font-bold">Club account</span>
          </span>
          <span className="text-[15px] font-extrabold">{placing ? "Placing orders…" : `Place ${cards.length} orders · ${inr(toPay)}`}</span>
        </button>
      </div>
    </>
  );
}

function Row({ label, value, green = false }: { label: string; value: string; green?: boolean }) {
  return (
    <div className={`flex justify-between py-0.5 ${green ? "font-semibold text-veg" : "text-ink-2"}`}>
      <span>{label}</span>
      <span>{value}</span>
    </div>
  );
}
