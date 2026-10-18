import { t } from '../../../platform/i18n'
import { block } from '../../ui/items'
import { part } from '../../ui/part'
import type { Mode, ToolDef } from '../../ui/tools'
import { noVace } from '../vace'
import op from './op'

const subject = (mode: 'modify' | 'replace'): Mode => ({
  panel: part(() => import('../ui/SubjectPanel').then(({ SubjectPanel }) => ({ node, src }) => <SubjectPanel node={node} src={src} mode={mode} />)),
  layer: part(() => import('../ui/SubjectMarks').then((m) => m.SubjectLayer)),
})

export default {
  op,
  entries: [
    { bar: 'video', slot: 'subject', order: 2, item: (c) => ({ label: t('vt.subject.modify'), act: () => c.open('subjectModify'), ...block(noVace(c.meta[2])) }) },
    { bar: 'video', slot: 'subject', order: 3, item: (c) => ({ label: t('vt.subject.replace'), act: () => c.open('subjectReplace'), ...block(noVace(c.meta[2])) }) },
  ],
  modes: { subjectModify: subject('modify'), subjectReplace: subject('replace') },
} satisfies ToolDef
