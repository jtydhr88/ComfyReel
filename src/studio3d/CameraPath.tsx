import { t } from '../platform/i18n'
import { cameraPose } from './build'
import { Field, Num } from './fields'
import { addKey, applyMove, PATH_MOVES, patchKey, removeKey, setLookAt } from './pathEdit'
import type { Spec, SpecCamera, V3 } from './spec'
import type { StudioStage } from './stage'
import { useStudio } from './state'

const FIXED = ''

export function CameraPath({ stage, spec, camera: c }: { stage: StudioStage | null; spec: Spec; camera: SpecCamera }) {
  const edit = useStudio((s) => s.edit)
  const set = useStudio((s) => s.set)
  const time = useStudio((s) => s.time)
  const waypoint = useStudio((s) => (s.waypoint?.camera === c.id ? s.waypoint.index : null))
  const pose = () => cameraPose(stage!.built!, spec, c, stage!.time)
  const look = c.keyframes[0].look_at
  const pick = (index: number) => {
    set({ waypoint: { camera: c.id, index } })
    stage?.seek(c.keyframes[index].t)
    set({ time: c.keyframes[index].t })
  }
  const setAxis = (index: number, axis: number, v: number) => {
    const position = [...c.keyframes[index].position] as V3
    position[axis] = v
    edit(patchKey(spec, c.id, index, { position }))
  }
  return (
    <div className="cr-s3-path">
      <b>{t('studio3d.path.title')}</b>
      <div className="cr-s3-path-moves">
        {PATH_MOVES.map((m) => (
          <button
            key={m}
            disabled={!stage?.built}
            onClick={() => { const p = pose(); edit(applyMove(spec, c.id, m, p.position, p.target)); set({ waypoint: null }) }}
          >
            {t(`studio3d.path.move.${m}`)}
          </button>
        ))}
      </div>
      <Field label={t('studio3d.path.lookAt')}>
        <select value={typeof look === 'string' ? look : FIXED} onChange={(e) => edit(setLookAt(spec, c.id, e.target.value || pose().target.map((v) => Math.round(v * 100) / 100) as V3))}>
          <option value={FIXED}>{t('studio3d.path.fixed')}</option>
          {spec.objects.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
        </select>
      </Field>
      <div className="cr-s3-path-head">
        <span>{t('studio3d.keyframes')}</span>
        <button disabled={!stage?.built} title={t('studio3d.path.addHint')} onClick={() => edit(addKey(spec, c.id, time, pose().position))}>{t('studio3d.path.add')}</button>
      </div>
      {c.keyframes.map((k, i) => (
        <div key={`${i}-${k.t}`} className={`cr-s3-path-key${waypoint === i ? ' is-selected' : ''}`} onClick={() => pick(i)}>
          <Num value={k.t} onCommit={(v) => edit(patchKey(spec, c.id, i, { t: Math.min(spec.duration, Math.max(0, v)) }))} />
          {k.position.map((v, j) => <Num key={j} value={v} onCommit={(n) => setAxis(i, j, n)} />)}
          <button disabled={c.keyframes.length < 2} title={t('studio3d.path.remove')} onClick={(e) => { e.stopPropagation(); set({ waypoint: null }); edit(removeKey(spec, c.id, i)) }}>×</button>
        </div>
      ))}
    </div>
  )
}
