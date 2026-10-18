import { absolute } from '../../canvas/commands'
import { BASE } from '../../canvas/layout'
import { isKind, useReel, type ReelNode } from '../../canvas/store'
import { t } from '../../platform/i18n'
import { openVideo, seek } from '../../platform/media'
import { cropToUrl } from '../image/transform'

export type FrameAt = 'first' | 'current' | 'last'

export const liveTime = (id: string) => document.querySelector<HTMLVideoElement>(`.react-flow__node[data-id="${id}"] video`)?.currentTime ?? 0

export async function grabFrame(src: string, at: FrameAt, current: number): Promise<{ url: string; aspect: number }> {
  const video = await openVideo(src)
  await seek(video, at === 'first' ? 0 : at === 'last' ? video.duration : current)
  const url = await cropToUrl(video, 0, 0, video.videoWidth, video.videoHeight, `frame-${at}.png`)
  return { url, aspect: video.videoWidth / video.videoHeight }
}

function frameStamp(seconds: number): string {
  const ms = Math.round(Math.max(0, seconds) * 1000)
  const pad = (v: number, n = 2) => String(v).padStart(n, '0')
  const [h, m, s] = [Math.floor(ms / 3600000), Math.floor(ms / 60000) % 60, Math.floor(ms / 1000) % 60]
  return `${h ? `${pad(h)}:` : ''}${pad(m)}:${pad(s)}.${pad(ms % 1000, 3)}`
}

const STACK = 30
const CAPTURE_GAP = 100

export async function captureFrame(source: ReelNode, src: string, at: FrameAt, current: number): Promise<string> {
  const { url, aspect } = await grabFrame(src, at, current)
  const { nodes, addNode, link } = useReel.getState()
  const slot = Math.max(0, ...nodes.flatMap((n) => (isKind(n, 'image') && n.data.capture?.[0] === source.id ? [n.data.capture[1] + 1] : [])))
  const origin = absolute(source, nodes)
  const name = at === 'current' ? t('pav.frameShot', frameStamp(current)) : t(`tools.frame.${at}`)
  const shift = STACK * slot
  const id = addNode('image', { x: origin.x + (source.measured?.width ?? BASE) + CAPTURE_GAP + shift, y: origin.y + shift }, { outputs: [url], aspect, name, capture: [source.id, slot] })
  link(source.id, id)
  const { nodes: next, edges, setGraph } = useReel.getState()
  setGraph(next.map((n) => (n.id === id ? { ...n, zIndex: slot } : n)), edges)
  return name
}
