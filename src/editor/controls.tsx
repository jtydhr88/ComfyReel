import type { ReactNode } from 'react'

import type { ExposeUi } from '../actionkit/ExposePanel'
import type { CheckboxProps, IconButtonProps, SelectProps, TextFieldProps, ToggleProps } from '../actionkit/ParamsForm'
import { IconArrowUp, IconLayers, IconTrash } from '../ui/icons'

function TextField({ label, value, placeholder, onChange }: TextFieldProps) {
  return <input className="cre-input" type="text" aria-label={label} value={value} placeholder={placeholder} onChange={(e) => onChange(e.target.value)} />
}

function Checkbox({ label, checked, onChange }: CheckboxProps) {
  return <label className="cre-check"><input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} /><span>{label}</span></label>
}

const Toggle = ({ label, checked, onChange }: ToggleProps) => <Checkbox label={label} checked={checked} onChange={onChange} />

function Select({ label, value, options, onChange }: SelectProps) {
  return (
    <select className="cre-input" aria-label={label} value={value} onChange={(e) => onChange(e.target.value)}>
      {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
    </select>
  )
}

const ICONS: Record<IconButtonProps['icon'], ReactNode> = {
  up: <IconArrowUp size={14} />,
  down: <span className="cre-flip"><IconArrowUp size={14} /></span>,
  remove: <IconTrash size={14} />,
  batch: <IconLayers size={14} />,
}

function IconButton({ icon, label, active, disabled, onClick }: IconButtonProps) {
  return (
    <button type="button" className={`cre-icon${active ? ' is-active' : ''}`} title={label} aria-label={label} aria-pressed={active} disabled={disabled} onClick={onClick}>
      {ICONS[icon]}
    </button>
  )
}

export const EDITOR_UI: ExposeUi = { TextField, Toggle, Checkbox, Select, IconButton }
