"use client";

export function Stepper({
  value,
  step,
  prefix = "",
  onChange,
}: {
  value: number;
  step: number;
  prefix?: string;
  onChange: (n: number) => void;
}) {
  return (
    <div className="flex h-11 w-[132px] items-center justify-between rounded-xl border border-line bg-white text-veg">
      <button type="button" className="h-full w-10 text-xl font-bold" onClick={() => onChange(Math.max(0, value - step))}>
        −
      </button>
      <input
        inputMode="numeric"
        className="w-12 bg-transparent text-center text-[15px] font-extrabold text-ink outline-none"
        value={`${prefix}${value}`}
        onChange={(e) => onChange(Number(e.target.value.replace(/\D/g, "")) || 0)}
      />
      <button type="button" className="h-full w-10 text-xl font-bold" onClick={() => onChange(value + step)}>
        +
      </button>
    </div>
  );
}
