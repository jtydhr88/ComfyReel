import { deriveOp } from '../../canvas/derive'
import { useReel } from '../../canvas/store'
import { t } from '../../platform/i18n'
import { agentOp } from '../../tools/ops'
import { nodeOf, type Args } from '../command'

export default (args: Args) => {
  const source = nodeOf(args.id)
  const [op, kind, label] = agentOp(String(args.tool), args.params ?? {})
  const id = deriveOp(source, op, label ?? t(`bot.tool.${args.tool}`), kind)
  if (args.prompt) useReel.getState().patch(id, { prompt: String(args.prompt) })
  return { id }
}
