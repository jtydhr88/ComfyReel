import { useEffect, useState, type CSSProperties, type ReactNode } from 'react'

import type {
  ActionUi, CheckboxProps, ColorProps, IconButtonProps, NumberFieldProps, SelectProps, SliderProps, TextFieldProps, ToggleProps,
} from '../../actionkit/ParamsForm'
import { ColorButton, toHexa } from '../../opening/ui/ColorPicker'
import { IconArrowUp, IconLayers, IconTrash } from '../../ui/icons'
import { typed } from '../numberLimits'
import '../../styles/generation.css'
import '../../styles/workflows.css'
import '../../styles/opening.css'
import '../../styles/actions.css'

function Slider({ label, value, min, max, step, onChange }: SliderProps) {
  const fill = { '--fill': `${max > min ? ((value - min) / (max - min)) * 100 : 0}%` } as CSSProperties
  return (
    <div className="cr-slider cr-act-slider">
      <input type="range" aria-label={label} min={min} max={max} step={step} value={value} style={fill} onChange={(e) => onChange(Number(e.target.value))} />
    </div>
  )
}

function NumberField({ label, value, min, max, step, integer, onChange }: NumberFieldProps) {
  const [text, setText] = useState(String(value ?? ''))
  const limits = { min, max, integer }
  const reset = () => setText(String(value ?? ''))
  useEffect(() => { if (typed(text, limits).value !== value) reset() }, [value])
  const commit = (raw: string) => {
    const next = typed(raw, limits)
    setText(next.text)
    if (next.value !== undefined) onChange(next.value)
  }
  return (
    <div className="cr-params-input cr-act-number">
      <input
        type="number"
        aria-label={label}
        inputMode={integer ? 'numeric' : 'decimal'}
        min={min}
        max={max}
        step={step}
        value={text}
        onChange={(e) => commit(e.target.value)}
        onBlur={reset}
      />
    </div>
  )
}

function Toggle({ label, checked, onChange }: ToggleProps) {
  return (
    <label className="cr-lens-switch cr-act-toggle">
      <input type="checkbox" aria-label={label} checked={checked} onChange={(e) => onChange(e.target.checked)} /><span /><em>{label}</em>
    </label>
  )
}

function Checkbox({ label, checked, onChange }: CheckboxProps) {
  return <label className="cr-check cr-act-check"><input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />{label}</label>
}

function Select({ label, value, options, onChange }: SelectProps) {
  return (
    <select className="cr-act-select" aria-label={label} value={value} onChange={(e) => onChange(e.target.value)}>
      {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
    </select>
  )
}

function TextField({ label, value, placeholder, onChange }: TextFieldProps) {
  return (
    <div className="cr-params-input cr-act-text">
      <input aria-label={label} value={value} placeholder={placeholder ?? label} onChange={(e) => onChange(e.target.value)} />
    </div>
  )
}

function TextArea({ label, value, placeholder, onChange }: TextFieldProps) {
  return <textarea className="cr-act-textarea" aria-label={label} value={value} placeholder={placeholder} onChange={(e) => onChange(e.target.value)} />
}

const Color = ({ label, value, onChange }: ColorProps) => (
  <ColorButton label={label} title={label} value={value} fallback="#ffffff" onChange={(hex, alpha) => onChange(toHexa(hex, alpha))} />
)

const ICONS: Record<IconButtonProps['icon'], () => ReactNode> = {
  up: () => <IconArrowUp size={14} />,
  down: () => <span className="cr-act-flip"><IconArrowUp size={14} /></span>,
  remove: () => <IconTrash size={14} />,
  batch: () => <IconLayers size={14} />,
}

function IconButton({ icon, label, active, disabled, onClick }: IconButtonProps) {
  return (
    <button type="button" className={`cr-act-icon${active ? ' is-active' : ''}`} title={label} aria-label={label} aria-pressed={active} disabled={disabled} onClick={onClick}>
      {ICONS[icon]()}
    </button>
  )
}

export const ACTION_UI: ActionUi = { Slider, NumberField, Toggle, Checkbox, Select, TextField, TextArea, Color, IconButton }
