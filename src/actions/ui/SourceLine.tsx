import { t } from '../../platform/i18n'
import { sourceName } from '../sources'
import '../../styles/actions.css'

interface Props {
  path: string
  stale?: boolean
  onRelink?: () => void
  onUnlink?: () => void
}

export function SourceLine({ path, stale, onRelink, onUnlink }: Props) {
  const source = t('links.source', sourceName(path))
  return (
    <div className="cr-source">
      <span title={source}>{source}</span>
      {stale && <em>{t('actionkit.link.stale')}</em>}
      {stale && onRelink && <button type="button" onClick={onRelink}>{t('actionkit.link.relink')}</button>}
      {onUnlink && <button type="button" onClick={onUnlink}>{t('actionkit.link.unlink')}</button>}
    </div>
  )
}
