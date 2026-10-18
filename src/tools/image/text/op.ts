import { editGraph } from '../../../generation/workflows'
import type { OpDef } from '../../ops'

declare module '../../ops' {
  interface ToolOps { replaceText: { type: 'replaceText'; edits: [string, string][] } }
}

export default {
  type: 'replaceText',
  output: 'image',
  needs: 'image',
  build: (op, inputs) => {
    const changes = op.edits.map(([from, to]) => `the text "${from}" to "${to}"`).join(', and ')
    return editGraph(inputs.images[0], `Change ${changes}. Keep the font, color, size and position of the text, and keep everything else in the image unchanged.`)
  },
  agent: { name: 'replace_text', params: (p) => ({ type: 'replaceText', edits: [[String(p.from ?? ''), String(p.to ?? '')]] }) },
} satisfies OpDef<'replaceText'>
