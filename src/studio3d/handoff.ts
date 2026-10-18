import { uploadFile } from '../platform/comfy/api'
import { t } from '../platform/i18n'
import { shortId } from '../platform/id'
import { BASE, sizeFor } from '../canvas/layout'
import { ratioOf } from '../generation/models'
import { defaultSettings } from '../generation/settings'
import { announce, listProjects, loadProject, nextCanvasName, SaveConflict, saveProject } from '../canvas/projects'
import { edgeId, newNodeId, type NodePatch, type Project, type ReelNode } from '../canvas/store'

const GAP = 120

function node(kind: 'image' | 'video', x: number, y: number, data: NodePatch): ReelNode {
  return {
    id: newNodeId(kind),
    type: kind,
    position: { x, y },
    data: { name: '', prompt: '', model: '', settings: defaultSettings(kind), outputs: [], current: 0, text: '', job: null, error: '', ...data },
  } as ReelNode
}

async function targetCanvas(): Promise<string> {
  return new URLSearchParams(location.search).get('canvas') ?? (await listProjects())[0]?.id ?? shortId() + shortId()
}

function place(project: Project, kind: 'image' | 'video', url: string, name: string, ratio: string): Project {
  const right = Math.max(0, ...project.nodes.map((n) => n.position.x + (n.measured?.width ?? BASE)))
  const top = project.nodes.length ? Math.min(...project.nodes.map((n) => n.position.y)) : 0
  const x = project.nodes.length ? right + GAP : 0
  const aspect = ratioOf(ratio)
  const source = node(kind, x, top, { name, outputs: [url], aspect, settings: { ...defaultSettings(kind), ratio } })
  const video = node('video', x + sizeFor(aspect)[0] + GAP, top, {
    name: t('studio3d.canvasVideoName', name),
    prompt: t(kind === 'image' ? 'studio3d.canvasImagePrompt' : 'studio3d.canvasVideoPrompt', `@${name}`),
    model: 'minimax-h3',
    settings: { ...defaultSettings('video'), ratio, mode: 'reference' },
  })
  return { ...project, nodes: [...project.nodes, source, video], edges: [...project.edges, { id: edgeId(source.id, video.id), source: source.id, target: video.id }] }
}

export async function sendToCanvas(file: Blob, kind: 'image' | 'video', name: string, ratio: string): Promise<string> {
  const url = await uploadFile(file, `${name}.${kind === 'image' ? 'png' : 'mp4'}`)
  const id = await targetCanvas()
  const write = async (): Promise<void> => {
    const project = (await loadProject(id)) ?? { name: await nextCanvasName(), nodes: [], edges: [], viewport: { x: 0, y: 0, zoom: 1 } }
    try {
      announce(id, await saveProject(id, place(project, kind, url, name, ratio), project.rev ?? 0))
    } catch (e) {
      if (e instanceof SaveConflict) return write()
      throw e
    }
  }
  await (navigator.locks ? navigator.locks.request(`comfyreel-project-${id}`, write) : write())
  return id
}
