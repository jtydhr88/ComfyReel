import { runAction } from '../actionTools'
import { needArgs, type Args } from '../command'

export default (args: Args) => {
  needArgs(args, { action: 'a custom action id or name from list_actions' }, '{"action": "<id>", "inputs": ["<id>"], "params": {"Strength": 0.5}}')
  return runAction(args)
}
