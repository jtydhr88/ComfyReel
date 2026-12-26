import { isMotion, useReel } from '../../canvas/store'
import { canGenerate, inputKey } from '../../generation/generate'
import { run, useCancelling } from '../../generation/jobs'
import { stopJob, useJobStatus } from '../../nodes/JobStatus'
import { t } from '../../platform/i18n'
import { attempt } from '../../ui/Toast'
import { MotionForm } from './MotionForm'

const Status = ({ id, started }: { id: string; started: number }) => <small className="cr-notice">{useJobStatus(id, started).label}</small>

export function MotionPanel({ id }: { id: string }) {
  const node = useReel((s) => s.nodes.find((n) => n.id === id))
  const cancelling = useCancelling((s) => !!s[id])
  if (!isMotion(node) || !node.data.film) return null
  const { job, error, genKey } = node.data
  return (
    <>
      <h4>{t('add.motion')}</h4>
      <MotionForm node={node} />
      {job && <Status id={job.id} started={job.started} />}
      {error && !job && <small className="cr-notice is-warn">{error}</small>}
      <div className="cr-tl-actions">
        {job ? <button onClick={() => attempt(stopJob(node))}>{t('gen.stop')}</button>
          : <button disabled={cancelling || !canGenerate(node) || genKey === inputKey(node)} onClick={() => void run(id)}>{t('motion.render')}</button>}
      </div>
    </>
  )
}
