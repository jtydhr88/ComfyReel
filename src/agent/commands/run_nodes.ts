import { canGenerate, notInstalled } from '../../generation/generate'
import { run } from '../../generation/jobs'
import { nodeOf, type Args } from '../command'

export default async (args: Args) => {
  const started: string[] = []
  const skipped: { id: string; reason: string }[] = []
  for (const id of args.ids ?? []) {
    const node = nodeOf(id)
    if (node.data.job) skipped.push({ id: node.id, reason: 'already running' })
    else if (notInstalled(node).length) skipped.push({ id: node.id, reason: `model files not installed: ${notInstalled(node).join(', ')}` })
    else if (!canGenerate(node)) skipped.push({ id: node.id, reason: 'missing prompt or required inputs' })
    else started.push(node.id)
  }
  await Promise.all(started.map(run))
  return { started, skipped }
}
