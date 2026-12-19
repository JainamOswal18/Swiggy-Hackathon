import Link from "next/link";
import { AddressBar, BottomNav, CategoryRow, DishTile, Screen, SearchBar, StarBadge, VerticalTabs } from "@/components/ui";
import { RESTAURANTS } from "@/lib/swiggy/mock-data";

export default function FoodHome() {
  const top = [...RESTAURANTS].sort((a, b) => b.rating - a.rating).slice(0, 4);
  const jain = RESTAURANTS.filter((r) => r.menu.some((i) => i.jain === "tagged"));
  return (
    <>
      <Screen>
        <section className="rounded-b-[28px] bg-gradient-to-b from-forest to-forest-2 pb-4">
          <AddressBar />
          <VerticalTabs active="food" />
          <div className="-mt-px bg-forest-2 pt-4">
            <SearchBar placeholder="Try 'Something light to eat'" />
            <CategoryRow active="all" />
          </div>
          <Link
            href="/party"
            className="mx-4 mt-3 flex items-center justify-between rounded-2xl bg-white/10 px-4 py-3 text-white ring-1 ring-white/20"
          >
            <div>
              <div className="text-[11px] font-bold uppercase tracking-wider text-white/70">New in Party</div>
              <div className="text-base font-extrabold">Swiggy for Clubs 🎓</div>
              <div className="text-xs text-white/80">Food for your club event, within budget</div>
            </div>
            <span className="text-2xl">›</span>
          </Link>
        </section>

        <h2 className="px-4 pt-5 text-lg font-extrabold">Top rated near you</h2>
        <Rail items={top} />

        <h2 className="px-4 pt-5 text-lg font-extrabold">Explore Jain Food</h2>
        <Rail items={jain} />

        <h2 className="px-4 pt-5 text-lg font-extrabold">What&apos;s on your mind?</h2>
        <div className="no-scrollbar flex gap-4 overflow-x-auto px-4 py-3">
          {[
            ["🍛", "Biryani"],
            ["🍕", "Pizza"],
            ["🍟", "Fries"],
            ["🌯", "Rolls"],
            ["🥪", "Sandwich"],
            ["🍰", "Cake"],
          ].map(([e, l]) => (
            <div key={l} className="flex shrink-0 flex-col items-center gap-1">
              <span className="grid h-16 w-16 place-items-center rounded-full bg-amber-50 text-3xl">{e}</span>
              <span className="text-xs text-ink-2">{l}</span>
            </div>
          ))}
        </div>
      </Screen>
      <BottomNav active="food" />
    </>
  );
}

function Rail({ items }: { items: typeof RESTAURANTS }) {
  return (
    <div className="no-scrollbar flex gap-3 overflow-x-auto px-4 py-3">
      {items.map((r) => (
        <div key={r.id} className="w-36 shrink-0">
          <DishTile emoji={r.emoji} hue={r.hue} className="h-36 w-36 rounded-2xl" />
          <div className="mt-2 truncate text-[15px] font-bold">{r.name}</div>
          <div className="flex items-center gap-1 text-[13px]">
            <StarBadge rating={r.rating} /> <span className="text-ink-3">• {r.etaMins - 5}-{r.etaMins} mins</span>
          </div>
          <div className="truncate text-xs text-ink-3">{r.cuisine}</div>
        </div>
      ))}
    </div>
  );
}
