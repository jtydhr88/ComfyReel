import * as THREE from 'three'
import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'

import { FPS } from './build'
import { normalize, type Spec } from './spec'
import type { StudioStage } from './stage'

interface Track { node: THREE.Object3D; key: 'position' | 'quaternion'; values: number[] }

export async function exportGlb(stage: StudioStage): Promise<Blob> {
  const { built, spec } = stage
  if (!built || !spec) throw new Error('empty scene')
  const start = stage.time
  const tracks: Track[] = []
  const both = (node: THREE.Object3D) => tracks.push({ node, key: 'position', values: [] }, { node, key: 'quaternion', values: [] })
  for (const id of built.motions.keys()) both(built.nodes.get(id)!)
  for (const cam of built.cameras.values()) both(cam)
  for (const actor of built.actors.values()) for (const bone of actor.bones()) tracks.push({ node: bone, key: 'quaternion', values: [] })
  const times = Array.from({ length: Math.round(spec.duration * FPS) + 1 }, (_, i) => i / FPS)
  for (const t of times) {
    stage.seek(t)
    for (const tr of tracks) tr.values.push(...tr.node[tr.key].toArray())
  }
  stage.seek(start)
  const clip = new THREE.AnimationClip(spec.title || 'Scene', spec.duration, tracks.map((tr) => tr.key === 'position'
    ? new THREE.VectorKeyframeTrack(`${tr.node.uuid}.position`, times, tr.values)
    : new THREE.QuaternionKeyframeTrack(`${tr.node.uuid}.quaternion`, times, tr.values)))
  const timeline = { version: 1, duration: spec.duration, shots: spec.shots.map((s) => ({ cameraId: s.camera, start: s.start, end: s.end })) }
  built.content.userData = { studioRoot: true, blockingStudioTimeline: JSON.stringify(timeline), studioSpec: JSON.stringify(spec) }
  const out = await new GLTFExporter().parseAsync(built.content, { binary: true, animations: [clip], trs: false })
  return new Blob([out as ArrayBuffer], { type: 'model/gltf-binary' })
}

export async function readGlb(file: Blob): Promise<Spec | null> {
  const buf = await file.arrayBuffer()
  if (buf.byteLength < 20 || new TextDecoder().decode(buf.slice(0, 4)) !== 'glTF') throw new Error('not a GLB')
  const gltf = await new GLTFLoader().parseAsync(buf, '')
  let saved: string | undefined
  gltf.scene.traverse((o) => { saved ??= o.userData.studioSpec })
  return saved ? normalize(JSON.parse(saved), 'auto') : null
}
