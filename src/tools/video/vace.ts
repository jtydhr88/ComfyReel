import { missingIn } from '../../generation/models'
import { t } from '../../platform/i18n'
import { VACE } from './subjectVace'

const MAX_SECONDS = 15

export const vaceMissing = () => missingIn(VACE)[0]

export function noVace(length: number): string | undefined {
  const vace = vaceMissing()
  if (vace) return t('models.notInstalled', vace)
  return length > MAX_SECONDS ? t('vt.subject.tooLong') : undefined
}
