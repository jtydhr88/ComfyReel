import { BASE } from '../../canvas/layout'
import { freeSpot } from '../../canvas/placement'
import { useReel } from '../../canvas/store'
import { VIDEO_RATIOS } from '../../generation/models'
import { scriptFrom } from '../../script/script'
import { viewportCenter, type Args } from '../command'

export default (args: Args) => {
  const script = scriptFrom(args)
  if (args.aspect_ratio != null) {
    if (!VIDEO_RATIOS.includes(String(args.aspect_ratio))) throw new Error(`aspect_ratio must be one of ${VIDEO_RATIOS.join(', ')}`)
    script.ratio = String(args.aspect_ratio)
  }
  const at = args.x != null && args.y != null ? { x: Number(args.x), y: Number(args.y) } : freeSpot(viewportCenter(), BASE, BASE)
  const id = useReel.getState().addNode('script', at, { script, name: script.title || undefined })
  return { id, shots: script.shots.length }
}
