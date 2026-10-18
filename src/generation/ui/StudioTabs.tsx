import { useEffect } from 'react'
import { create } from 'zustand'

import { readUserJson, writeUserJson } from '../../platform/comfy/api'
import { shortId } from '../../platform/id'
import { t } from '../../platform/i18n'
import { FILM_LOOKS, STACK, stackOf, type FilmLook, type Lens, type Stack } from '../lens'
import { IconClose } from '../../ui/icons'

const FILE = 'comfyreel/film-looks.json'

const useLooks = create<{ saved: FilmLook[]; loaded: boolean }>(() => ({ saved: [], loaded: false }))

function store(saved: FilmLook[]) {
  useLooks.setState({ saved })
  void writeUserJson(FILE, saved)
}

export type Tab = 'narrative' | 'visual' | 'camera'

const label = (field: keyof Stack, key?: string) => (key ? t(`studio.${field}.${key}`) : '')

export function stackLabel(tab: Tab, lens: Lens): string {
  if (tab === 'narrative') return [label('genre', lens.genre), label('rhythm', lens.rhythm)].filter(Boolean).join(', ')
  if (tab === 'visual') return [label('palette', lens.palette), label('styling', lens.styling), label('lighting', lens.lighting)].filter(Boolean).join(', ')
  return `${lens.camera}, ${lens.focal}mm, ƒ/${lens.aperture}`
}

function Choice({ field, lens, set, general }: { field: keyof Stack; lens: Lens; set: (part: Partial<Lens>) => void; general?: boolean }) {
  const keys = Object.keys(STACK[field])
  return (
    <section className="cr-studio-field">
      <h5>{t(`studio.${field}`)}</h5>
      <div className="cr-studio-chips">
        {general && <button className={lens[field] ? '' : 'is-active'} onClick={() => set({ [field]: undefined })}>{t('studio.general')}</button>}
        {keys.map((k) => <button key={k} className={lens[field] === k ? 'is-active' : ''} onClick={() => set({ [field]: lens[field] === k ? undefined : k })}>{t(`studio.${field}.${k}`)}</button>)}
      </div>
    </section>
  )
}

export function NarrativeTab({ lens, set }: { lens: Lens; set: (part: Partial<Lens>) => void }) {
  return (
    <div className="cr-studio-tab">
      <Choice field="genre" lens={lens} set={set} general />
      <Choice field="rhythm" lens={lens} set={set} general />
      <button className="cr-studio-reset" onClick={() => set({ genre: undefined, rhythm: undefined })}>{t('studio.resetAll')}</button>
    </div>
  )
}

export function VisualTab({ lens, set }: { lens: Lens; set: (part: Partial<Lens>) => void }) {
  return (
    <div className="cr-studio-tab">
      <Choice field="lighting" lens={lens} set={set} />
      <Choice field="palette" lens={lens} set={set} />
      <Choice field="styling" lens={lens} set={set} />
    </div>
  )
}

const EMPTY: Stack = { genre: undefined, rhythm: undefined, lighting: undefined, palette: undefined, styling: undefined }

const same = (a: Stack, b: Stack) => (Object.keys(STACK) as (keyof Stack)[]).every((k) => (a[k] ?? '') === (b[k] ?? ''))

export function Looks({ lens, set }: { lens: Lens; set: (part: Partial<Lens>) => void }) {
  const { saved, loaded } = useLooks()
  useEffect(() => {
    if (!loaded) void readUserJson<FilmLook[]>(FILE, []).then((saved) => useLooks.setState({ saved, loaded: true }))
  }, [loaded])
  const current = stackOf(lens)
  const empty = same(current, EMPTY)
  const save = () => {
    const name = prompt(t('studio.lookName'), [stackLabel('narrative', lens), stackLabel('visual', lens)].filter(Boolean).join(' · '))?.trim()
    if (name) store([...saved, { id: shortId(), name, stack: current }])
  }
  return (
    <div className="cr-studio-looks">
      <span>{t('studio.looks')}</span>
      {[...FILM_LOOKS, ...saved].map((look) => (
        <span key={look.id} className={`cr-studio-look${same(current, look.stack) ? ' is-active' : ''}`}>
          <button onClick={() => set({ ...EMPTY, ...look.stack, on: true })}>{look.name ?? t(`studio.look.${look.id}`)}</button>
          {look.name && <button title={t('studio.deleteLook')} onClick={() => store(saved.filter((l) => l.id !== look.id))}><IconClose size={10} /></button>}
        </span>
      ))}
      <button className="cr-studio-save" disabled={empty} onClick={save}>{t('studio.saveLook')}</button>
    </div>
  )
}
