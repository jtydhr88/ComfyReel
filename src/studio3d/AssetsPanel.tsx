import { useRef, type ReactNode } from 'react'

import { t } from '../platform/i18n'
import { IconCube, IconEye, IconPlus } from '../ui/icons'
import { CameraPath } from './CameraPath'
import { Field, Num } from './fields'
import { readGlb } from './glb'
import { IconCamera, IconEyeOff, IconFolder, IconPerson, IconSun } from './icons'
import { assetPath, writeAsset } from './projects'
import { PEOPLE, type Spec, type SpecObject, type V3 } from './spec'
import { POSES } from './specRules'
import type { StudioStage } from './stage'
import { moveElement, useStudio } from './state'

const BODY = ['male', 'female', 'boy', 'girl', 'hero_m', 'hero_f']

function ObjectInspector({ spec, o }: { spec: Spec; o: SpecObject }) {
  const edit = useStudio((s) => s.edit)
  const patch = (p: Partial<SpecObject>) => edit({ ...spec, objects: spec.objects.map((x) => (x.id === o.id ? { ...x, ...p } : x)) })
  const setAxis = (axis: number, v: number) => {
    const delta: V3 = [0, 0, 0]
    delta[axis] = v - o.position[axis]
    edit(moveElement(spec, o.id, delta, 0))
  }
  const person = PEOPLE.test(o.type)
  return (
    <>
      <Field label={t('studio3d.name')}>
        <input defaultValue={o.name} key={o.id + o.name} onBlur={(e) => e.target.value.trim() && e.target.value !== o.name && patch({ name: e.target.value.trim() })} />
      </Field>
      <Field label={t('studio3d.position')}>{o.position.map((v, i) => <Num key={i} value={v} onCommit={(n) => setAxis(i, n)} />)}</Field>
      <Field label={t('studio3d.rotation')}><Num value={o.rotation_y} step={5} onCommit={(n) => edit(moveElement(spec, o.id, [0, 0, 0], n - o.rotation_y))} /></Field>
      <Field label={t('studio3d.color')}><input type="color" value={o.color ?? '#b8b8b8'} onChange={(e) => patch({ color: e.target.value })} /></Field>
      {person && (
        <>
          <Field label={t('studio3d.pose')}>
            <select value={o.pose ?? 'stand'} onChange={(e) => patch({ pose: e.target.value })}>{POSES.map((p) => <option key={p} value={p}>{t(`studio3d.pose.${p}`)}</option>)}</select>
          </Field>
          <Field label={t('studio3d.body')}>
            <select value={o.body ?? (o.type === 'child' ? 'girl' : 'male')} onChange={(e) => patch({ body: e.target.value })}>
              {BODY.map((b) => <option key={b} value={b}>{t(`studio3d.body.${b}`)}</option>)}
            </select>
          </Field>
        </>
      )}
    </>
  )
}

function Inspector({ stage }: { stage: StudioStage | null }) {
  const spec = useStudio((s) => s.spec)
  const selected = useStudio((s) => s.selected)
  const edit = useStudio((s) => s.edit)
  if (!spec || !selected) return <div className="cr-s3-empty">{t('studio3d.inspectorEmpty')}</div>
  const o = spec.objects.find((x) => x.id === selected)
  if (o) return <div className="cr-s3-inspector"><ObjectInspector spec={spec} o={o} /></div>
  const c = spec.cameras.find((x) => x.id === selected)
  if (!c) return null
  const patch = (p: Partial<typeof c>) => edit({ ...spec, cameras: spec.cameras.map((x) => (x.id === c.id ? { ...x, ...p } : x)) })
  return (
    <div className="cr-s3-inspector">
      <Field label={t('studio3d.name')}>
        <input defaultValue={c.name} key={c.id + c.name} onBlur={(e) => e.target.value.trim() && e.target.value !== c.name && patch({ name: e.target.value.trim() })} />
      </Field>
      <Field label={t('studio3d.fov')}><input type="range" min={10} max={90} value={c.fov} onChange={(e) => patch({ fov: Number(e.target.value) })} /><span>{c.fov}°</span></Field>
      <CameraPath stage={stage} spec={spec} camera={c} />
    </div>
  )
}

function Row({ id, name, icon, hidden }: { id: string; name: string; icon: ReactNode; hidden?: boolean }) {
  const selected = useStudio((s) => s.selected === id)
  const spec = useStudio((s) => s.spec)
  const set = useStudio((s) => s.set)
  const edit = useStudio((s) => s.edit)
  return (
    <div className={`cr-s3-row-item${selected ? ' is-selected' : ''}${hidden ? ' is-hidden' : ''}`} data-element={id} onClick={() => set({ selected: id })}>
      {icon}<span>{name}</span>
      {hidden !== undefined && spec && (
        <button
          title={t(hidden ? 'studio3d.show' : 'studio3d.hide')}
          onClick={(e) => { e.stopPropagation(); edit({ ...spec, objects: spec.objects.map((o) => (o.id === id ? { ...o, hidden: !hidden } : o)) }) }}
        >{hidden ? <IconEyeOff /> : <IconEye size={14} />}</button>
      )}
    </div>
  )
}

export function AssetsPanel({ stage }: { stage: StudioStage | null }) {
  const spec = useStudio((s) => s.spec)
  const meta = useStudio((s) => s.meta)
  const file = useRef<HTMLInputElement>(null)
  const importGlb = async (f: File) => {
    const { spec: current, edit, set } = useStudio.getState()
    try {
      const saved = await readGlb(f)
      if (saved) return edit(saved)
      const src = await writeAsset(assetPath(meta!.id, `${Date.now()}.glb`), f)
      const id = `model${Date.now().toString(36)}`
      if (current) edit({ ...current, objects: [...current.objects, { id, name: f.name.replace(/\.glb$/i, ''), type: 'model', position: [0, 0, 0], rotation_y: 0, src }] })
      set({ selected: id })
    } catch (e) {
      alert(t('studio3d.importFailed', e instanceof Error ? e.message : String(e)))
    }
  }
  const people = spec?.objects.filter((o) => PEOPLE.test(o.type)) ?? []
  const props = spec?.objects.filter((o) => !PEOPLE.test(o.type)) ?? []
  return (
    <aside className="cr-s3-assets">
      <header>
        <IconFolder /><b>{t('studio3d.projectAssets')}</b>
        <button title={t('studio3d.importGlb')} onClick={() => file.current?.click()}><IconPlus size={16} /></button>
        <input ref={file} type="file" accept=".glb" hidden onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void importGlb(f) }} />
      </header>
      <div className="cr-s3-tree">
        {spec && (
          <>
            <div className="cr-s3-tree-root"><IconCube size={14} />{spec.title || meta?.name}</div>
            {people.length > 0 && <div className="cr-s3-tree-group">{t('studio3d.groupCharacters')}</div>}
            {people.map((o) => <Row key={o.id} id={o.id} name={o.name} icon={<IconPerson size={14} />} hidden={!!o.hidden} />)}
            {props.length > 0 && <div className="cr-s3-tree-group">{t('studio3d.groupProps')}</div>}
            {props.map((o) => <Row key={o.id} id={o.id} name={o.name} icon={<IconCube size={14} />} hidden={!!o.hidden} />)}
            <div className="cr-s3-tree-group">{t('studio3d.groupCameras')}</div>
            {spec.cameras.map((c) => <Row key={c.id} id={c.id} name={c.name} icon={<IconCamera size={14} />} />)}
            <div className="cr-s3-tree-group">{t('studio3d.groupLights')}</div>
            {spec.lights.map((l, i) => <div key={i} className="cr-s3-row-item is-static"><IconSun size={14} /><span>{l.name}</span></div>)}
          </>
        )}
      </div>
      <Inspector stage={stage} />
    </aside>
  )
}
