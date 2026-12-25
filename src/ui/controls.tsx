import type { ReactNode } from "react";

export function Label({ children }: { children: ReactNode }) {
  return (
    <div className="mt-3 mb-1 text-[11px] font-bold tracking-widest uppercase" style={{ color: "var(--muted)" }}>
      {children}
    </div>
  );
}

export function Segmented<T extends string>({ value, options, onChange, disabled }: { value: T; options: [T, string][]; onChange: (v: T) => void; disabled?: boolean }) {
  return (
    <div className="grid auto-cols-fr grid-flow-col gap-1">
      {options.map(([v, label]) => (
        <button key={v} disabled={disabled} className={`btn min-h-9 px-1 text-xs ${value === v ? "btn-on" : ""}`} onClick={() => onChange(v)}>
          {label}
        </button>
      ))}
    </div>
  );
}

export function Slider({ label, value, min, max, step, onChange, fmt }: { label: string; value: number; min: number; max: number; step: number; onChange: (v: number) => void; fmt: (v: number) => string }) {
  return (
    <label className="mt-2 block text-xs font-semibold">
      <span className="flex justify-between">
        <span>{label}</span>
        <span style={{ color: "var(--muted)" }}>{fmt(value)}</span>
      </span>
      <input type="range" min={min} max={max} step={step} value={value} onChange={(e) => onChange(Number(e.target.value))} />
    </label>
  );
}
