import { BASE } from '../../canvas/layout'
import { freeSpot } from '../../canvas/placement'
import { currentOutput, useReel } from '../../canvas/store'
import { addSubject, loadSubjects, subjectLink, useLibrary, type SubjectKind } from '../../library/library'
import { nodeOf, viewportCenter, type Args } from '../command'

export default async (args: Args) => {
  await loadSubjects()
  const subjects = useLibrary.getState().subjects
  if (args.action === 'list') return { subjects: subjects.map((s) => ({ id: s.id, name: s.name, kind: s.kind, description: s.description, image: s.image })) }
  if (args.action === 'place') {
    const subject = subjects.find((s) => s.id === args.id || s.name === args.id)
    if (!subject) throw new Error(`no subject ${JSON.stringify(args.id)}; call subjects action=list`)
    const target = args.target ? nodeOf(args.target) : null
    const at = target ? freeSpot({ x: target.position.x - BASE - 120, y: target.position.y }, BASE, BASE) : freeSpot(viewportCenter(), BASE, BASE)
    const { addNode, link } = useReel.getState()
    const id = addNode('image', at, { outputs: [subject.image], name: subject.name, prompt: subject.description, subject: subjectLink(subject) })
    if (target) link(id, target.id)
    return { id }
  }
  if (args.action === 'save') {
    const node = nodeOf(args.id)
    const image = currentOutput(node)
    if (node.type !== 'image' || !image) throw new Error('save needs an image node with an output')
    const kind = (['character', 'scene', 'prop'].includes(args.kind) ? args.kind : 'character') as SubjectKind
    await addSubject({ name: String(args.name || node.data.name), kind, description: String(args.description || node.data.prompt), image })
    return { saved: args.name || node.data.name }
  }
  throw new Error('action must be list, place or save')
}
