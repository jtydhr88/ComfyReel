import type { XYPosition } from '@xyflow/react'

import { t } from '../platform/i18n'
import { STYLE_SIZE } from '../canvas/layout'
import { loadMaterials, markUsed, materialName, materialOf, type Material } from './materials'
import { defaultSettings } from './settings'
import { edgeId, upstream, useReel, withData, type NodeOf, type Project, type ReelNode } from '../canvas/store'

const STYLE_GAP = 100

export const STYLE_TARGETS = ['image', 'script']

export const styleNodeOf = (id: string) => upstream(id).find((n): n is NodeOf<'style'> => n.type === 'style')

export const nodeStyle = (node: ReelNode) => materialOf(styleNodeOf(node.id)?.data.settings.style)

const styleData = (m: Material) => ({ name: t('p2.styleNodeName', materialName(m)), settings: { ...defaultSettings('style'), style: m.id } })

export function placeStyle(m: Material, at: XYPosition, target?: ReelNode): string {
  const { addNode, link, patch } = useReel.getState()
  const pos = target ? { x: target.position.x - STYLE_SIZE - STYLE_GAP, y: target.position.y } : { x: at.x - STYLE_SIZE / 2, y: at.y - STYLE_SIZE / 2 }
  const id = addNode('style', pos, styleData(m))
  if (target) {
    link(id, target.id)
    if (m.base && target.type === 'image') patch(target.id, { model: m.base })
  }
  markUsed(m.id)
  return id
}

export function swapStyle(id: string, m: Material) {
  const { patch, nodes, edges } = useReel.getState()
  patch(id, styleData(m))
  if (m.base) for (const e of edges.filter((x) => x.source === id)) if (nodes.find((n) => n.id === e.target)?.type === 'image') patch(e.target, { model: m.base })
  markUsed(m.id)
}

const legacyStyle = (n: ReelNode) => (n.data.settings as { style?: string }).style

export async function migrateStyles(project: Project): Promise<Project> {
  if (project.nodes.some((n) => n.type !== 'style' && legacyStyle(n))) await loadMaterials()
  const nodes: ReelNode[] = []
  const edges = [...project.edges]
  const taken = new Set(project.nodes.map((n) => n.id))
  for (const n of project.nodes) {
    const m = materialOf(legacyStyle(n))
    if (n.type === 'style' || !m) {
      nodes.push(n)
      continue
    }
    const { style: _, ...settings } = n.data.settings as typeof n.data.settings & { style?: string }
    if (n.type === 'video') {
      nodes.push(withData(n, { settings, prompt: [n.data.prompt, `Style: ${m.prompt}.`].filter(Boolean).join('\n') }))
      continue
    }
    if (!STYLE_TARGETS.includes(n.type)) {
      nodes.push(n)
      continue
    }
    nodes.push(withData(n, { settings }))
    const id = `y-${n.id}`
    if (taken.has(id)) continue
    nodes.push({
      id,
      type: 'style',
      parentId: n.parentId,
      position: { x: n.position.x - STYLE_SIZE - STYLE_GAP, y: n.position.y },
      data: { prompt: '', model: '', outputs: [], current: 0, text: '', job: null, error: '', ...styleData(m) },
    })
    edges.push({ id: edgeId(id, n.id), source: id, target: n.id })
  }
  return { ...project, nodes, edges }
}
