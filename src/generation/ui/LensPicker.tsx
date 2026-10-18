import { useRef, useState } from 'react'

import { t } from '../../platform/i18n'
import { DEFAULT_LENS, LENS_OPTIONS, type Lens } from '../lens'
import { kindNode, useReel, type NodeOf } from '../../canvas/store'
import { IconClose, stroke } from '../../ui/icons'
import { Popover } from '../../ui/Popover'
import { Looks, NarrativeTab, stackLabel, VisualTab, type Tab } from './StudioTabs'
import '../../styles/generation.css'

const IconCamera = ({ size = 16 }: { size?: number }) => stroke(size, <><path d="M3 6.5h3l1.5-2h5l1.5 2h3v9H3z" /><circle cx="10" cy="10.8" r="2.8" /></>)

type Field = keyof typeof LENS_OPTIONS

const FIELDS: Field[] = ['camera', 'lens', 'focal', 'aperture']

const TABS: Tab[] = ['narrative', 'visual', 'camera']

const caption = (field: Field, value: string | number) => (field === 'focal' ? 'mm' : field === 'aperture' ? `ƒ/${value}` : String(value))

const IconLens = ({ size = 44 }: { size?: number }) => stroke(size, <><circle cx="10" cy="10" r="7" /><circle cx="10" cy="10" r="4.2" /><circle cx="10" cy="10" r="1.6" /></>)

function Face({ field, value, at, ghost }: { field: Field; value: string | number; at: number; ghost?: boolean }) {
  if (field === 'focal') return <b>{value}</b>
  if (ghost && (field === 'camera' || field === 'lens')) return <span>{value}</span>
  if (field === 'aperture') return <i className="cr-lens-iris" style={{ borderWidth: `${4 + at * 2}px` }} />
  return field === 'camera' ? <IconCamera size={44} /> : <IconLens />
}

function Wheel({ field, value, onChange }: { field: Field; value: string | number; onChange: (v: string | number) => void }) {
  const list: (string | number)[] = LENS_OPTIONS[field]
  const at = Math.max(0, list.indexOf(value))
  const near = (d: number) => (at + d + list.length) % list.length
  const step = (d: number) => onChange(list[near(d)])
  return (
    <div className="cr-lens-wheel" onWheel={(e) => step(e.deltaY > 0 ? 1 : -1)}>
      <button className="cr-lens-ghost" title={caption(field, list[near(-1)])} onClick={() => step(-1)}><Face field={field} value={list[near(-1)]} at={near(-1)} ghost /></button>
      <div className="cr-lens-card">
        <small>{t(`lens.${field}`)}</small>
        <Face field={field} value={value} at={at} />
      </div>
      <button className="cr-lens-ghost" title={caption(field, list[near(1)])} onClick={() => step(1)}><Face field={field} value={list[near(1)]} at={near(1)} ghost /></button>
      <div className="cr-lens-caption">{caption(field, value)}</div>
    </div>
  )
}

export function LensPicker({ node }: { node: NodeOf<'image'> }) {
  const ref = useRef<HTMLButtonElement>(null)
  const [open, setOpen] = useState(false)
  const [tab, setTab] = useState<Tab>('camera')
  const lens = node.data.settings.lens ?? DEFAULT_LENS
  const set = (part: Partial<Lens>) => {
    const { settings } = kindNode(node.id, 'image')!.data
    useReel.getState().patch(node.id, { settings: { ...settings, lens: { ...(settings.lens ?? DEFAULT_LENS), ...part } } })
  }
  return (
    <>
      <button ref={ref} className={`cr-gen-icon cr-lens-btn${lens.on ? ' is-on' : ''}`} title={t('lens.title')} onClick={() => setOpen(!open)}><IconCamera /></button>
      <Popover anchor={ref.current} open={open} onClose={() => setOpen(false)} align="center" className="cr-lens">
        <header>{t('lens.title')}<button onClick={() => setOpen(false)}><IconClose size={16} /></button></header>
        <div className="cr-studio-stack">
          {TABS.map((k) => (
            <button key={k} className={tab === k ? 'is-active' : ''} onClick={() => setTab(k)}>
              <small>{t(`studio.tab.${k}`)}</small>
              <span>{stackLabel(k, lens) || t('studio.auto')}</span>
            </button>
          ))}
        </div>
        {tab === 'camera' && (
          <div className="cr-lens-wheels">
            {FIELDS.map((f) => <Wheel key={f} field={f} value={lens[f]} onChange={(v) => set({ [f]: v, on: true })} />)}
          </div>
        )}
        {tab === 'narrative' && <NarrativeTab lens={lens} set={(part) => set({ ...part, on: true })} />}
        {tab === 'visual' && <VisualTab lens={lens} set={(part) => set({ ...part, on: true })} />}
        <Looks lens={lens} set={set} />
        <footer>
          <label className="cr-lens-switch">
            {t(lens.on ? 'lens.on' : 'lens.off')}
            <input type="checkbox" checked={lens.on} onChange={(e) => set({ on: e.target.checked })} />
            <span />
          </label>
        </footer>
      </Popover>
    </>
  )
}
