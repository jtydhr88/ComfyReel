import { recordCanvas } from '../three/record'
import { shotAt } from './spec'
import type { StudioStage } from './stage'

const VIDEO_FPS = 30

export const canRecord = () => typeof VideoEncoder !== 'undefined'

export function recordStudio(stage: StudioStage, width: number, height: number): Promise<Blob> {
  const spec = stage.spec!
  return recordCanvas({ width, height, fps: VIDEO_FPS, duration: spec.duration, render: (t) => stage.captureFrame(t, shotAt(spec, t), width, height) })
}
