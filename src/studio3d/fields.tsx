import type { ReactNode } from 'react'

export function Num({ value, onCommit, step = 0.1 }: { value: number; onCommit: (v: number) => void; step?: number }) {
  return (
    <input
      type="number"
      step={step}
      defaultValue={Math.round(value * 100) / 100}
      key={value}
      onBlur={(e) => { const v = Number(e.target.value); if (Number.isFinite(v) && v !== value) onCommit(v) }}
      onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur() }}
    />
  )
}

export function Field({ label, children }: { label: string; children: ReactNode }) {
  return <label className="cr-s3-field"><span>{label}</span><div>{children}</div></label>
}
