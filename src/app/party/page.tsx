import Link from "next/link";
import { BottomNav, CategoryRow, DishTile, Screen, SearchBar, StarBadge } from "@/components/ui";
import { RESTAURANTS } from "@/lib/swiggy/mock-data";

export default function PartyTab() {
  return (
    <>
      <Screen>
        <section className="bg-gradient-to-b from-forest to-forest-2 pt-4">
          <SearchBar placeholder="Try 'Sweets'" />
          <CategoryRow active="party" />
          <div className="flex items-end justify-between px-5 pb-4 pt-3">
            <div className="text-amber-100">
              <div className="text-sm font-semibold tracking-[0.3em]">HOST YOUR</div>
              <div className="font-serif text-5xl font-black italic leading-none text-amber-200">PARTY!</div>
            </div>
            <div className="text-5xl">🥳🍕</div>
          </div>
        </section>

        {/* Swiggy for Clubs entry point */}
        <Link href="/clubs/new" className="mx-4 -mt-1 block overflow-hidden rounded-3xl bg-white shadow-[0_8px_24px_rgba(0,0,0,0.12)] ring-1 ring-line">
          <div className="flex items-center gap-3 bg-gradient-to-r from-brand to-[#ff7a2f] px-4 py-3 text-white">
            <span className="text-3xl">🎓</span>
            <div className="flex-1">
              <div className="text-[11px] font-bold uppercase tracking-wider text-white/85">New · Swiggy for Clubs</div>
              <div className="text-lg font-extrabold leading-tight">Planning a club event?</div>
            </div>
          </div>
          <div className="space-y-2 px-4 py-3 text-[13px] text-ink-2">
            <div className="flex gap-2">✅ Tell us headcount, budget per head and veg / Jain / non-veg split</div>
            <div className="flex gap-2">🍱 Say what to serve; get a menu across restaurants, plus drinks and plates from Instamart</div>
            <div className="flex gap-2">🧾 Download a bill for reimbursement; earn Swiggy credit for your club</div>
          </div>
          <div className="mx-4 mb-4 rounded-xl bg-brand py-3 text-center text-[15px] font-extrabold text-white">Plan event food</div>
        </Link>

        <div className="no-scrollbar mt-4 flex gap-2 overflow-x-auto px-4">
          {["Filter", "Sort by", "Veg/Non-Veg", "Ratings 4.0+", "Bulk orders"].map((f) => (
            <span key={f} className="shrink-0 rounded-xl border border-line px-3 py-1.5 text-[13px] font-medium text-ink-2">
              {f}
            </span>
          ))}
        </div>

        <div className="space-y-4 p-4">
          {RESTAURANTS.map((r) => (
            <div key={r.id} className="overflow-hidden rounded-3xl bg-white shadow-[0_4px_16px_rgba(0,0,0,0.08)] ring-1 ring-line">
              <div className="relative">
                <DishTile emoji={r.emoji} hue={r.hue} className="h-40 w-full" />
                {r.offer && (
                  <span className="absolute bottom-2 left-3 text-sm font-extrabold text-white drop-shadow">{r.offer}</span>
                )}
                <span className="absolute bottom-2 right-3 rounded-lg bg-white px-2 py-1 text-[11px] font-bold">
                  {r.etaMins - 5}-{r.etaMins} MINS
                </span>
              </div>
              <div className="px-4 py-3">
                <div className="text-lg font-extrabold">{r.name}</div>
                <div className="flex items-center gap-1 text-[13px] text-ink-2">
                  <StarBadge rating={r.rating} /> ({r.ratingCount}) • {r.area}, {r.distanceKm} km
                </div>
                <div className="text-[13px] text-ink-3">
                  {r.cuisine} • ₹{r.costForTwo} for two
                </div>
              </div>
            </div>
          ))}
        </div>
      </Screen>
      <BottomNav active="food" />
    </>
  );
}
