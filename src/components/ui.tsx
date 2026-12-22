import Link from "next/link";
import type { ReactNode } from "react";

export const inr = (n: number) => "₹" + Math.round(n).toLocaleString("en-IN");

/* ---------- icons (simple inline SVGs) ---------- */

export function SearchIcon({ className = "h-5 w-5" }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" className={className}>
      <circle cx="11" cy="11" r="7" />
      <path d="m20 20-3.5-3.5" strokeLinecap="round" />
    </svg>
  );
}

export function MicIcon({ className = "h-5 w-5" }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className={className}>
      <rect x="9" y="3" width="6" height="11" rx="3" />
      <path d="M5 11a7 7 0 0 0 14 0M12 18v3" strokeLinecap="round" />
    </svg>
  );
}

export function BackIcon({ className = "h-6 w-6" }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" className={className}>
      <path d="M19 12H5m6-6-6 6 6 6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function StarBadge({ rating, className = "" }: { rating: number; className?: string }) {
  return (
    <span className={`inline-flex items-center gap-1 ${className}`}>
      <span className="grid h-4 w-4 place-items-center rounded-full bg-veg">
        <svg viewBox="0 0 24 24" className="h-2.5 w-2.5 fill-white">
          <path d="m12 2 3 7 7 .6-5.3 4.7 1.6 7.2L12 17.8 5.7 21.5l1.6-7.2L2 9.6 9 9z" />
        </svg>
      </span>
      <span className="font-semibold">{rating.toFixed(1)}</span>
    </span>
  );
}

/** The green-square veg mark or red-triangle non-veg mark */
export function DietMark({ veg }: { veg: boolean }) {
  return (
    <span
      className={`inline-grid h-3.5 w-3.5 shrink-0 place-items-center rounded-[3px] border-[1.5px] ${veg ? "border-veg" : "border-nonveg"}`}
    >
      {veg ? (
        <span className="h-1.5 w-1.5 rounded-full bg-veg" />
      ) : (
        <span className="h-0 w-0 border-x-[3.5px] border-b-[6px] border-x-transparent border-b-nonveg" />
      )}
    </span>
  );
}

/* ---------- Swiggy-style top section ---------- */

const TABS = [
  { id: "food", label: "Food", href: "/", emoji: "🍔" },
  { id: "instamart", label: "Instamart", href: "/instamart", emoji: "🧺", badge: "6 mins" },
  { id: "dineout", label: "Dineout", href: "#", emoji: "🍽️" },
] as const;

export function AddressBar({ dark = true, title = "Club HQ", line = "Seminar Hall, Shivajinagar, Pune" }) {
  return (
    <div className={`flex items-start justify-between px-4 pt-3 ${dark ? "text-white" : "text-ink"}`}>
      <div className="min-w-0">
        <div className="flex items-center gap-1 text-lg font-extrabold">
          {title} <span className="text-base">›</span>
        </div>
        <div className={`truncate text-xs ${dark ? "text-white/80" : "text-ink-3"}`}>{line}</div>
      </div>
      <div className="flex shrink-0 gap-2">
        <span className={`grid h-9 w-9 place-items-center rounded-full text-[9px] font-extrabold ${dark ? "bg-white/15" : "bg-white"} `}>
          FREE
        </span>
        <span className="grid h-9 w-9 place-items-center rounded-full bg-brand text-sm font-bold text-white">S</span>
      </div>
    </div>
  );
}

export function VerticalTabs({ active, tone = "forest" }: { active: "food" | "instamart"; tone?: "forest" | "mart" }) {
  return (
    <div className="mt-3 grid grid-cols-3 gap-1.5 px-3">
      {TABS.map((t) => {
        const on = t.id === active;
        const base =
          tone === "forest"
            ? on
              ? "bg-white/0 border-white/40 text-white"
              : "bg-white/10 border-transparent text-white/80"
            : on
              ? "bg-white border-mart-ink/30 text-ink"
              : "bg-white/60 border-transparent text-ink-2";
        return (
          <Link
            key={t.id}
            href={t.href}
            className={`relative flex h-[84px] flex-col items-center justify-end rounded-t-2xl border-x border-t pb-2 ${base}`}
          >
            <span className="mb-1 text-3xl leading-none">{t.emoji}</span>
            {"badge" in t && t.badge && (
              <span className="absolute top-[38px] rounded bg-blue-600 px-1.5 text-[10px] font-bold text-white">{t.badge}</span>
            )}
            <span className={`text-xs ${on ? "font-extrabold" : "font-semibold"}`}>{t.label}</span>
          </Link>
        );
      })}
    </div>
  );
}

export function SearchBar({ placeholder, vegToggle = true }: { placeholder: string; vegToggle?: boolean }) {
  return (
    <div className="flex gap-2 px-4">
      <div className="flex h-12 flex-1 items-center gap-3 rounded-2xl bg-white px-3 text-ink-3 shadow-sm">
        <SearchIcon />
        <span className="flex-1 truncate text-[15px]">{placeholder}</span>
        <span className="h-5 w-px bg-line" />
        <MicIcon className="h-5 w-5 text-brand" />
      </div>
      {vegToggle && (
        <div className="flex h-12 w-14 flex-col items-center justify-center rounded-2xl bg-white shadow-sm">
          <span className="text-[10px] font-extrabold text-ink">VEG</span>
          <span className="mt-0.5 flex h-3.5 w-7 items-center rounded-full bg-veg/90 px-0.5">
            <span className="ml-auto h-2.5 w-2.5 rounded-full bg-white" />
          </span>
        </div>
      )}
    </div>
  );
}

const CATEGORIES = [
  { id: "all", label: "All", href: "/", icon: "▦" },
  { id: "offers", label: "Offers", href: "#", icon: "🏷" },
  { id: "party", label: "Party", href: "/party", icon: "🎉" },
  { id: "bolt", label: "Bolt", href: "#", icon: "⚡" },
  { id: "train", label: "Food on Train", href: "#", icon: "🚆" },
  { id: "gourmet", label: "Gourmet", href: "#", icon: "👨‍🍳" },
];

export function CategoryRow({ active }: { active: string }) {
  return (
    <div className="no-scrollbar mt-3 flex gap-5 overflow-x-auto px-4">
      {CATEGORIES.map((c) => {
        const on = c.id === active;
        return (
          <Link key={c.id} href={c.href} className="flex shrink-0 flex-col items-center gap-1 pb-2">
            <span className={`text-lg leading-none ${on ? "" : "opacity-80"}`}>{c.icon}</span>
            <span className={`text-[13px] ${on ? "font-bold text-white" : "font-medium text-white/80"}`}>{c.label}</span>
            <span className={`h-[3px] w-10 rounded-full ${on ? "bg-white" : "bg-transparent"}`} />
          </Link>
        );
      })}
    </div>
  );
}

export function BottomNav({ active = "food" }: { active?: string }) {
  const items = [
    { id: "food", label: "Food", href: "/", icon: "🍲" },
    { id: "bolt", label: "Bolt", href: "#", icon: "⚡" },
    { id: "clubs", label: "Clubs", href: "/clubs", icon: "🎓" },
    { id: "reorder", label: "Reorder", href: "#", icon: "↻" },
  ];
  return (
    <nav className="grid shrink-0 grid-cols-4 border-t border-line bg-white pb-2 pt-1.5">
      {items.map((i) => (
        <Link key={i.id} href={i.href} className="flex flex-col items-center gap-0.5">
          <span className={`text-lg ${active === i.id ? "" : "opacity-60 grayscale"}`}>{i.icon}</span>
          <span className={`text-[11px] ${active === i.id ? "font-bold text-brand" : "text-ink-3"}`}>{i.label}</span>
        </Link>
      ))}
    </nav>
  );
}

/* ---------- generic pieces ---------- */

export function Screen({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <main className={`no-scrollbar flex-1 overflow-y-auto ${className}`}>{children}</main>;
}

export function TopBar({ title, subtitle, back = "/", right }: { title: string; subtitle?: string; back?: string; right?: ReactNode }) {
  return (
    <header className="sticky top-0 z-10 flex items-center gap-3 border-b border-line bg-white px-3 py-3">
      <Link href={back} aria-label="Back" className="text-ink">
        <BackIcon />
      </Link>
      <div className="min-w-0 flex-1">
        <div className="truncate text-[15px] font-extrabold">{title}</div>
        {subtitle && <div className="truncate text-xs text-ink-3">{subtitle}</div>}
      </div>
      {right}
    </header>
  );
}

/** Square dish photo in a list; nothing when the menu has no photo. */
export function DishPhoto({ src, className = "h-14 w-14" }: { src?: string; className?: string }) {
  if (!src) return null;
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={src} alt="" loading="lazy" className={`shrink-0 rounded-xl bg-[#f2f2f7] object-cover ${className}`} />;
}

export function DishTile({ emoji, hue, imageUrl, className = "" }: { emoji: string; hue: string; imageUrl?: string; className?: string }) {
  if (imageUrl)
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={imageUrl} alt="" className={`object-cover ${className}`} style={{ background: hue }} />;
  return (
    <div className={`grid place-items-center ${className}`} style={{ background: `radial-gradient(circle at 50% 40%, #fff8, transparent 60%), ${hue}` }}>
      <span className="text-5xl drop-shadow">{emoji}</span>
    </div>
  );
}

/** "2026-12-22" → "22 Dec 2026" (dates are stored as the form's yyyy-mm-dd). */
export function niceDate(d: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(d);
  if (!m) return d;
  const mon = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][Number(m[2]) - 1];
  return mon ? `${Number(m[3])} ${mon} ${m[1]}` : d;
}
