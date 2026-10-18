import { annotated, api, uploadFile, viewUrl, type FileRef, type PromptGraph } from '../platform/comfy/api'
import { queuePrompt, waitForFiles } from '../platform/comfy/queue'
import { snap } from '../platform/snap'
import { frameCount, recordCanvas } from '../three/record'
import { newId, vec, type CharacterTrack, type Composition } from './model'
import { addCharacter } from './ops'
import { BODY_MODEL, DETR_MODEL, patchGlb } from './sam'
import { ensureTrack } from './trackEdit'

export const MOCAP_FPS = 12
export const MOCAP_MAX_SECONDS = 10
const WIDTH = 640

export interface Take { blob: Blob; duration: number }

export async function sampleVideo(video: HTMLVideoElement, live: boolean, seconds: number, onFrame?: (k: number) => void): Promise<Take> {
  const duration = Math.min(MOCAP_MAX_SECONDS, seconds)
  const width = Math.min(WIDTH, snap(video.videoWidth, 2))
  const height = snap((width * video.videoHeight) / video.videoWidth, 2)
  const start = performance.now()
  const blob = await recordCanvas({
    width, height, fps: MOCAP_FPS, duration,
    render: async (t) => {
      if (live) {
        const wait = start + t * 1000 - performance.now()
        if (wait > 0) await new Promise((r) => setTimeout(r, wait))
        return video
      }
      await new Promise<void>((resolve) => {
        video.addEventListener('seeked', () => resolve(), { once: true })
        video.currentTime = t
      })
      return video
    },
    onFrame: (i, n) => onFrame?.((i + 1) / n),
  })
  return { blob, duration: frameCount(duration, MOCAP_FPS) / MOCAP_FPS }
}

function mocapGraph(video: string, tag: string): PromptGraph {
  return {
    m1: { class_type: 'LoadVideo', inputs: { file: annotated(video) } },
    m2: { class_type: 'GetVideoComponents', inputs: { video: ['m1', 0] } },
    m3: { class_type: 'UNETLoader', inputs: { unet_name: DETR_MODEL, weight_dtype: 'default' } },
    m4: { class_type: 'RTDETR_detect', inputs: { model: ['m3', 0], image: ['m2', 0], threshold: 0.4, class_name: 'person', max_detections: 1 } },
    m5: { class_type: 'SAM3DBody_Loader', inputs: { model_file: BODY_MODEL } },
    m6: { class_type: 'SAM3DBody_Predict', inputs: { sam3d_body_model: ['m5', 0], image: ['m2', 0], bboxes: ['m4', 0], run_hand_refinement: false, fov: 0, batch_size: 16 } },
    m7: { class_type: 'SAM3DBody_Smooth', inputs: { mhr_pose_data: ['m6', 0], strength: 1, method: 'savgol', window: 7, rotation_threshold_degrees: 30 } },
    m8: {
      class_type: 'BuildPoseFile',
      inputs: {
        pose_data: ['m7', 0], format: 'glb', 'format.mesh_style': 'body_mesh', 'format.mesh_style.bone_vis': 'off', 'format.mesh_style.shader': 'default',
        'format.bone_smooth_window': 0, sam3d_body_model: ['m5', 0], fps: MOCAP_FPS, camera_translation: 'off', track_index: 0,
      },
    },
    m9: { class_type: 'SaveGLB', inputs: { mesh: ['m8', 0], filename_prefix: `comfyreel/mocap/${tag}` } },
  }
}

export async function captureMotion(take: Take, onQueued?: (promptId: string) => void) {
  const tag = newId()
  const video = await uploadFile(take.blob, `mocap_${tag}.mp4`)
  const id = await queuePrompt(mocapGraph(video, tag))
  onQueued?.(id)
  await waitForFiles(id, 'm9')
  const file = ((await (await api(`/history/${id}`)).json())[id].outputs.m9 as { '3d': FileRef[] })['3d'][0]
  const { glb, info } = patchGlb(await (await fetch(viewUrl(file))).arrayBuffer(), true)
  return { url: await uploadFile(glb, `mocap_${tag}.glb`), info }
}

export function addPerformer(c: Composition, motion: Awaited<ReturnType<typeof captureMotion>>, take: Take, at: number, label: string): Composition | null {
  const end = Math.min(c.animation.duration, at + take.duration)
  if (end - at < 0.1) return null
  const [withActor, id] = addCharacter(c, 'mannequin', vec(), 0, {
    label, modelName: 'SAM 3D Body', modelUrl: motion.url, samSkinnedMesh: { format: 'glb', url: motion.url, ...motion.info }, samBoneAdjustments: {}, useMannequin: false, scale: vec(1, 1, 1),
  })
  const [base, ref] = ensureTrack(withActor, id, label)!
  const track = ref.track as CharacterTrack
  const next: CharacterTrack = { ...track, motionClips: [{ id: newId(), motion: 'mocap', source: motion.url, start: at, end }] }
  return { ...base, animation: { ...base.animation, characterTracks: base.animation.characterTracks.map((tr) => (tr.id === next.id ? next : tr)) } }
}
