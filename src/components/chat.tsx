import type { ChatMessage } from "@/lib/event-store";

export function Bubble({ m }: { m: ChatMessage }) {
  if (m.role === "me")
    return (
      <div className="flex justify-end">
        <div className="max-w-[80%] rounded-2xl rounded-br-md bg-brand px-3.5 py-2 text-[14px] font-semibold text-white">{m.text}</div>
      </div>
    );
  return (
    <div className="flex items-end gap-2">
      <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-gradient-to-br from-brand to-[#ff8a3d] text-[13px] text-white">✦</span>
      <div className="max-w-[82%] rounded-2xl rounded-bl-md bg-white px-3.5 py-2 text-[14px] text-ink shadow-[0_1px_2px_rgba(0,0,0,0.04)]">
        {m.text}
        {m.changes && m.changes.length > 0 && (
          <ul className="mt-1.5 space-y-0.5 border-t border-line pt-1.5 text-[12px] text-ink-2">
            {m.changes.map((c) => (
              <li key={c}>• {c}</li>
            ))}
          </ul>
        )}
        {m.money && <div className={`mt-1 text-[12px] font-bold ${/over budget/.test(m.money) ? "text-warn" : "text-veg"}`}>{m.money}</div>}
      </div>
    </div>
  );
}

export function Typing({ label }: { label?: string }) {
  return (
    <div className="flex items-end gap-2">
      <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-gradient-to-br from-brand to-[#ff8a3d] text-[13px] text-white">✦</span>
      <div className="flex items-center gap-2 rounded-2xl rounded-bl-md bg-white px-3.5 py-2.5 text-[13px] text-ink-3">
        <span className="flex gap-1">
          {[0, 1, 2].map((i) => (
            <span key={i} className="h-1.5 w-1.5 animate-bounce rounded-full bg-ink-3" style={{ animationDelay: `${i * 120}ms` }} />
          ))}
        </span>
        {label}
      </div>
    </div>
  );
}
