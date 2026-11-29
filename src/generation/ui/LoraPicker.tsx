import { useEffect, useState } from 'react'

import { t } from '../../platform/i18n'
import { DEFAULT_LORA_STRENGTH, fitOf, loadLoras, loraLabel, reloadLoras, toggleLoraFavorite, useLoras, type LoraEntry, type LoraPick } from '../loras'
import { hostNames } from '../../platform/comfy/instances'
import { modelOf, takesLoras, type VideoMode } from '../models'
import { kindNode, useReel, type NodeOf } from '../../canvas/store'
import { IconClose, IconPlus, IconSearch } from '../../ui/icons'
import { IconStar, IconStarFilled } from './icons'
import '../../styles/gen-settings.css'

type Tab = 'all' | 'favorites'

/** Video modes that run as several takes or on another model: the node's LoRAs are not used there. */
const WITHOUT_LORAS: VideoMode[] = ['long', 'keyframes']

function Row({ entry, favorite, tag, onPick }: { entry: LoraEntry; favorite: boolean; tag?: string; onPick: () => void }) {
  return (
    <div className="cr-lora-row">
      <button className={`cr-lora-star${favorite ? ' is-on' : ''}`} title={t('lora.favorite')} onClick={() => toggleLoraFavorite(entry.name)}>
        {favorite ? <IconStarFilled size={12} /> : <IconStar size={12} />}
      </button>
      <button className="cr-lora-pick" title={entry.name} onClick={onPick}>
        <span>{loraLabel(entry.name)}</span>
        {tag && <em>{tag}</em>}
      </button>
    </div>
  )
}

export function LoraPicker({ node }: { node: NodeOf<'image'> | NodeOf<'video'> }) {
  const { all, favorites, unreachable } = useLoras()
  const [adding, setAdding] = useState(false)
  const [tab, setTab] = useState<Tab>('all')
  const [query, setQuery] = useState('')
  const model = modelOf(node.data.model)
  const mode = node.type === 'video' ? node.data.settings.mode : undefined
  const fits = takesLoras(node.data.model) && !node.data.op && !(mode && WITHOUT_LORAS.includes(mode))
  useEffect(() => { if (fits) void loadLoras() }, [fits])
  if (!fits) return null
  const picks = node.data.settings.loras ?? []
  const set = (loras: LoraPick[]) => useReel.getState().patch(node.id, { settings: { ...kindNode(node.id, node.type)!.data.settings, loras: loras.length ? loras : undefined } })
  const needle = query.trim().toLowerCase()
  const listed = (all ?? [])
    .filter((l) => (tab === 'favorites' ? favorites.includes(l.name) : true))
    .filter((l) => !needle || l.name.toLowerCase().includes(needle))
    .filter((l) => !picks.some((p) => p.name === l.name))
  const family = model?.lora
  const fit = (l: LoraEntry) => (family ? fitOf(l.family, family) : 'other')
  const own = listed.filter((l) => fit(l) === 'model')
  const near = listed.filter((l) => fit(l) === 'line')
  const rest = listed.filter((l) => fit(l) === 'other')
  const tagOf = (l: LoraEntry) => (family ? t(l.family ? 'lora.otherModel' : 'lora.unknownModel') : undefined)
  const pick = (name: string) => { set([...picks, { name, strength: DEFAULT_LORA_STRENGTH }]); setAdding(false); setQuery('') }
  return (
    <div className="cr-lora">
      <div className="cr-lora-head"><span>{t('lora.title')}</span>{!adding && <button onClick={() => { setAdding(true); void reloadLoras() }}><IconPlus size={12} />{t('lora.add')}</button>}</div>
      {picks.map((p, i) => (
        <div key={p.name} className="cr-lora-item">
          <span title={p.name}>{loraLabel(p.name)}</span>
          <input type="range" min={0} max={2} step={0.05} value={p.strength} aria-label={t('lora.strength')}
            onChange={(e) => set(picks.map((x, j) => (j === i ? { ...x, strength: Number(e.target.value) } : x)))} />
          <b>{p.strength.toFixed(2)}</b>
          <button title={t('lora.remove')} onClick={() => set(picks.filter((_, j) => j !== i))}><IconClose size={10} /></button>
        </div>
      ))}
      {adding && (
        <div className="cr-lora-picker">
          <div className="cr-lora-tabs">
            {(['all', 'favorites'] as Tab[]).map((k) => <button key={k} className={tab === k ? 'is-on' : ''} onClick={() => setTab(k)}>{t(`lora.tab.${k}`)}</button>)}
            <button className="cr-lora-cancel" title={t('lora.cancel')} onClick={() => setAdding(false)}><IconClose size={10} /></button>
          </div>
          <label className="cr-lora-search"><IconSearch size={12} /><input value={query} placeholder={t('lora.search')} onChange={(e) => setQuery(e.target.value)} /></label>
          <div className="cr-lora-list">
            {all === null && <small>{t('lora.loading')}</small>}
            {unreachable.length > 0 && (
              <small className="cr-lora-offline">
                {t('lora.unreachable', hostNames(unreachable).join(t('vm.and')))}
                <button onClick={() => void reloadLoras()}>{t('lora.retry')}</button>
              </small>
            )}
            {all !== null && !listed.length && !unreachable.length && <small>{t(tab === 'favorites' ? 'lora.noFavorites' : 'lora.none')}</small>}
            {own.length > 0 && <h5>{t('lora.forModel', model!.label)}</h5>}
            {own.map((l) => <Row key={l.name} entry={l} favorite={favorites.includes(l.name)} onPick={() => pick(l.name)} />)}
            {near.length > 0 && <h5>{t('lora.sameLine')}</h5>}
            {near.map((l) => <Row key={l.name} entry={l} favorite={favorites.includes(l.name)} onPick={() => pick(l.name)} />)}
            {family && rest.length > 0 && <h5>{t('lora.others')}</h5>}
            {rest.map((l) => <Row key={l.name} entry={l} favorite={favorites.includes(l.name)} tag={tagOf(l)} onPick={() => pick(l.name)} />)}
          </div>
        </div>
      )}
    </div>
  )
}
