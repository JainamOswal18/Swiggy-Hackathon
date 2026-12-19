import Link from "next/link";
import { AddressBar, Screen, SearchIcon, VerticalTabs } from "@/components/ui";
import { SUPPLIES } from "@/lib/swiggy/mock-data";

export default function InstamartHome() {
  return (
    <>
      <Screen className="bg-mart">
        <AddressBar dark={false} title="6 Mins" line="To Club HQ: Seminar Hall, Shivajinagar, Pune" />
        <VerticalTabs active="instamart" tone="mart" />
        <div className="bg-white px-4 pb-4 pt-4">
          <div className="flex h-12 items-center gap-3 rounded-2xl border border-line px-3 text-ink-3">
            <span className="flex-1 text-[15px]">Search for &apos;Paper plates&apos;</span>
            <SearchIcon />
          </div>

          <div className="mt-4 rounded-3xl bg-gradient-to-br from-[#e5245e] to-[#b0103f] p-4 text-white">
            <div className="text-xs font-bold uppercase tracking-wider text-white/80">Party essentials</div>
            <div className="text-2xl font-black">Plates, cups & water in minutes</div>
            <div className="mt-3 grid grid-cols-2 gap-2">
              {SUPPLIES.slice(0, 4).map((p) => (
                <div key={p.id} className="rounded-2xl bg-white/15 p-3">
                  <div className="text-3xl">{p.emoji}</div>
                  <div className="mt-1 text-[13px] font-bold leading-tight">{p.name}</div>
                  <div className="text-xs text-white/80">
                    {p.packLabel} · ₹{p.price}
                  </div>
                </div>
              ))}
            </div>
          </div>

          <Link href="/clubs/new" className="mt-4 block rounded-2xl bg-brand-soft p-3 text-[13px] text-ink-2 ring-1 ring-brand/30">
            🎓 <span className="font-bold text-ink">Swiggy for Clubs</span> adds supplies to your event plan automatically, sized to the
            headcount.
          </Link>
        </div>
        <div className="bg-white py-2 text-center text-xs font-semibold text-ink-2">FREE DELIVERY on orders above ₹99</div>
      </Screen>
      <nav className="grid shrink-0 grid-cols-4 border-t border-line bg-white pb-2 pt-1.5 text-center text-[11px] text-ink-3">
        <span className="font-bold text-mart-ink">🧺<br />Instamart</span>
        <span>▦<br />Categories</span>
        <span>↻<br />Reorder</span>
        <span>🏷<br />Min 70% off</span>
      </nav>
    </>
  );
}
