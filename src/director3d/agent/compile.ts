import { cameraMove, type CameraMove } from '../cameraMoves'
import {
  CHARACTER_COLORS, DEFAULT_CAMERA_LOOK_AT, DEFAULT_CAMERA_POSITION, DEFAULT_JOINT_ANGLES, MAIN_CAMERA_ID, MAIN_CAMERA_TRACK_ID, cloneAngles, newCamera, newId,
  type BodyType, type Camera, type CameraKey, type CameraTrack, type Character, type Composition, type EntityKind, type EntityRef,
  type Group, type PoseId, type Prop, type PropAssetId, type TransformKey, type Vec3,
} from '../model'
import { lookAtRotation, removeEntities } from '../ops'
import { shapePoints, type PathShape } from '../paths'
import { POSES, bodyPreset } from '../presets'
import { sampleComposition, timelineTimes, upsertKey } from '../timeline'
import { DirectorError, type Args, type At, type CameraKeyCmd, type CharacterKey, type Command } from './validate'

export interface Media { mediaType: 'image' | 'video'; url: string }

export type OutputPlan =
  | { op: 'capture'; commandIndex: number; cameraId: string; views: string; aspectRatio: string }
  | { op: 'record'; commandIndex: number; aspectRatio: string; resolution: string; continueFrom?: string }

export interface Compiled { composition: Composition; refIds: Record<string, string>; outputPlans: OutputPlan[]; hasSceneMutations: boolean; warnings: string[] }

const ASSET_IDS: Record<string, PropAssetId> = {
  cube: 'mesh_cube', sphere: 'mesh_sphere', cylinder: 'mesh_cylinder', tree: 'tree_large', street_lamp: 'streetlamp', trash_can: 'trash_bin', arrow_marker: 'arrow',
}
const MOVE_IDS: Record<string, CameraMove> = {
  orbit: 'orbit',
  half_arc: 'halfArc',
  push_in: 'pushIn',
  pull_out: 'pullOut',
  pedestal_up: 'pedestalUp',
  truck_right: 'truckRight',
  spiral_up: 'spiralUp',
}
const DISTANCE: Record<string, number> = { closeup: 1.6, close: 2.6, medium: 4, full: 6, long: 9 }
const SHOT_FOV: Record<string, number> = { closeup: 35, close: 42, medium: 50, full: 55, long: 62 }
const KIND_FIELDS: Record<EntityKind, string[]> = {
  character: ['body', 'from_ref', 'at', 'facing', 'pose', 'scale', 'color'],
  prop: ['asset', 'at', 'scale', 'rotation_deg', 'color', 'image_ref'],
  camera: ['shot_size', 'angle', 'side', 'look_at', 'fov'],
  emptyObject: ['at'],
  group: ['members'],
}
const RADIUS: Partial<Record<PropAssetId, number>> = {
  mesh_cube: 0.5, mesh_sphere: 0.5, mesh_cylinder: 0.4, chair: 0.4, sofa: 0.9, square_table: 0.6, round_table: 0.6, wall_2m: 1, wall_3m: 1.5, column: 0.3,
  staircase: 0.9, tree_large: 0.5, rock: 0.45, bush: 0.45, car: 1.2, bicycle: 0.6, streetlamp: 0.15, bench: 0.8, trash_bin: 0.25,
}
const SEATS = new Set<PropAssetId>(['chair', 'sofa', 'bench'])
const FLAT = new Set<PropAssetId>(['arrow', 'area_marker', 'image_board'])
const LOOK_KINDS = new Set<EntityKind>(['character', 'prop', 'emptyObject', 'group'])
const MEMBER_KINDS = new Set<EntityKind>(['character', 'prop', 'emptyObject'])
const ASPECT_16_9 = 16 / 9

const r3 = (n: number) => {
  const v = Math.round(n * 1000) / 1000
  return Object.is(v, -0) ? 0 : v
}
const rv = (v: Vec3): Vec3 => ({ x: r3(v.x), y: r3(v.y), z: r3(v.z) })
const stageToWorld = (a: At): Vec3 => ({ x: r3(4 * a.x), y: 0, z: r3(2 - 4 * a.z) })
const clone = <T,>(v: T): T => JSON.parse(JSON.stringify(v))
const poseAngles = (pose?: string) => cloneAngles((pose && POSES[pose as PoseId]) || DEFAULT_JOINT_ANGLES)

function facingRotation(p: Vec3, facing: string, camera: Vec3): Vec3 {
  const base = (Math.atan2(camera.x - p.x, camera.z - p.z) * 180) / Math.PI
  let y = (facing === 'camera' ? base : facing === 'away' ? base + 180 : facing === 'left' ? base - 90 : base + 90) % 360
  if (y > 180) y -= 360
  if (y <= -180) y += 360
  return { x: 0, y: r3(y), z: 0 }
}

function bodyPatch(body: string): Partial<Character> {
  if (body === 'wolf') return { bodyType: 'mannequin', animalType: 'wolf', modelUrl: undefined, modelName: undefined, scale: { x: 1.05, y: 1.05, z: 1.05 } }
  const s = bodyPreset(body as BodyType).scale
  return {
    bodyType: body as BodyType,
    animalType: undefined,
    modelUrl: undefined,
    modelName: undefined,
    samSkinnedMesh: undefined,
    samBoneAdjustments: undefined,
    poseSkeleton: undefined,
    scale: { x: s, y: s, z: s },
  }
}

class Compiler {
  c: Composition
  temps = new Map<string, { kind: EntityKind; id: string; removed: boolean }>()
  removed = new Set<string>()
  outputPlans: OutputPlan[] = []
  timed: { time: number; index: number }[] = []
  mutated = false
  touched = new Set<string>()
  durationIndex: number | undefined

  constructor(c: Composition, readonly media: Record<string, Media>) {
    this.c = clone(c)
  }

  find(id: string): EntityRef | undefined {
    const c = this.c
    if (c.characters.some((e) => e.id === id)) return { kind: 'character', id }
    if (c.props.some((e) => e.id === id)) return { kind: 'prop', id }
    if (c.cameras.some((e) => e.id === id)) return { kind: 'camera', id }
    if (c.emptyObjects.some((e) => e.id === id)) return { kind: 'emptyObject', id }
    if (c.characterGroups.some((e) => e.id === id)) return { kind: 'group', id }
  }

  byLabel(label: string): EntityRef[] {
    const c = this.c
    const lists: [EntityKind, { id: string; label: string }[]][] = [
      ['character', c.characters],
      ['prop', c.props],
      ['camera', c.cameras],
      ['emptyObject', c.emptyObjects],
      ['group', c.characterGroups],
    ]
    return lists.flatMap(([kind, list]) => list.filter((e) => e.label === label && !this.removed.has(e.id)).map((e) => ({ kind, id: e.id })))
  }

  resolve(ref: string, i: number, kinds?: EntityKind | Set<EntityKind>): EntityRef {
    const temp = this.temps.get(ref)
    if (temp?.removed || this.removed.has(temp?.id ?? ref)) throw new DirectorError('removed_ref', `Reference "${ref}" was removed earlier in this batch.`, i)
    let hit: EntityRef | undefined = temp ?? this.find(ref)
    if (!hit) {
      const matches = this.byLabel(ref)
      if (matches.length > 1) {
        throw new DirectorError(
          'unknown_ref',
          `Reference "${ref}" matches ${matches.length} entities by label — use the entity id instead (see ref_ids or a read command's scene_summary).`,
          i,
        )
      }
      hit = matches[0]
    }
    if (!hit) {
      const candidates = [/\(\s*id\s*:\s*([A-Za-z0-9_-]{1,64})\s*\)\s*$/.exec(ref)?.[1], ref.replace(/\s*\([^()]*\)\s*$/, '').replace(/^@/, '').trim()].filter((s): s is string => !!s && s !== ref)
      for (const key of candidates) {
        const found = this.find(key) ?? this.byLabel(key)[0]
        if (found && !this.removed.has(found.id)) {
          hit = found
          break
        }
      }
    }
    if (!hit) throw new DirectorError('unknown_ref', `Reference "${ref}" does not exist in the current scene.`, i)
    const allowed = !kinds || (typeof kinds === 'string' ? kinds === hit.kind : kinds.has(hit.kind))
    if (!allowed) throw new DirectorError('wrong_ref_type', `Reference "${ref}" points to ${hit.kind}, which is invalid for this command.`, i)
    return { kind: hit.kind, id: hit.id }
  }

  claim(ref: string, kind: EntityKind, i: number): string {
    if (this.temps.has(ref) || this.find(ref) || this.removed.has(ref)) throw new DirectorError('duplicate_ref', `Temporary ref "${ref}" is ambiguous or duplicated.`, i)
    const id = newId()
    this.temps.set(ref, { kind, id, removed: false })
    return id
  }

  external(node: string, type: Media['mediaType'], i: number): Media {
    const m = this.media[node]
    if (!m) throw new DirectorError('external_ref_not_found', `Canvas node "${node}" was not resolved.`, i)
    if (m.mediaType !== type) throw new DirectorError('external_ref_wrong_type', `Canvas node "${node}" must be ${type}, not ${m.mediaType}.`, i)
    return m
  }

  mainCameraPos() {
    return this.c.cameras[0]?.position ?? DEFAULT_CAMERA_POSITION
  }

  point(id: string): Vec3 | undefined {
    const c = this.c
    const ch = c.characters.find((e) => e.id === id)
    if (ch) return { x: ch.position.x, y: ch.position.y + 1.2, z: ch.position.z }
    const empty = c.emptyObjects.find((e) => e.id === id)
    if (empty) return { ...empty.position }
    const prop = c.props.find((e) => e.id === id)
    if (prop) return { x: prop.position.x, y: prop.position.y + 0.5, z: prop.position.z }
    const group = c.characterGroups.find((g) => g.id === id)
    if (!group) return undefined
    const pts = group.members.map((m) => this.point(m.id)).filter((p): p is Vec3 => !!p)
    if (!pts.length) return undefined
    return rv({ x: pts.reduce((s, p) => s + p.x, 0) / pts.length, y: pts.reduce((s, p) => s + p.y, 0) / pts.length, z: pts.reduce((s, p) => s + p.z, 0) / pts.length })
  }

  groupFit(id: string, shot: string, side: string): number | undefined {
    const group = this.c.characterGroups.find((g) => g.id === id)
    if (!group) return undefined
    const pts = group.members.map((m) => this.point(m.id)).filter((p): p is Vec3 => !!p)
    if (pts.length < 2) return undefined
    const span = (v: number[]) => Math.max(...v) - Math.min(...v)
    const width = span(side === 'left' || side === 'right' ? pts.map((p) => p.z) : pts.map((p) => p.x))
    const height = span(pts.map((p) => p.y)) + 2.8
    const v = (SHOT_FOV[shot] * Math.PI) / 180
    const h = 2 * Math.atan(ASPECT_16_9 * Math.tan(v / 2))
    return 1.15 * Math.max(width / 2 / Math.tan(h / 2), height / 2 / Math.tan(v / 2)) + 1
  }

  placeCamera(cmd: Pick<Command, 'shot_size' | 'angle' | 'side' | 'look_at' | 'fov'>, i: number, current?: Camera): Camera {
    let targetId = current?.lookAtTarget ?? ''
    let fixed: Vec3 | undefined
    if (cmd.look_at) {
      const hit = this.resolve(cmd.look_at, i, LOOK_KINDS)
      if (hit.kind === 'prop') {
        targetId = ''
        fixed = this.point(hit.id)
      } else targetId = hit.id
    } else if (!current && this.c.characters[0]) targetId = this.c.characters[0].id
    const target = fixed ?? (targetId && targetId !== '__none__' ? this.point(targetId) : undefined) ?? current?.lookAt ?? { ...DEFAULT_CAMERA_LOOK_AT }
    const base = current ?? newCamera('', { lookAtTarget: targetId, lookAt: target })
    const [dx, dy, dz] = [base.position.x - target.x, base.position.y - target.y, base.position.z - target.z]
    const d0 = Math.hypot(dx, dy, dz)
    const shot = cmd.shot_size ?? (d0 < 2 ? 'closeup' : d0 < 3.2 ? 'close' : d0 < 5 ? 'medium' : d0 < 7.5 ? 'full' : 'long')
    const angle = cmd.angle ?? (dy > 3 ? 'bird_eye' : dy < -0.5 ? 'worm_eye' : 'level')
    const side = cmd.side ?? (Math.abs(dx) > Math.abs(dz) ? (dx < 0 ? 'left' : 'right') : dz < 0 ? 'back' : 'front')
    const move = !current || !!(cmd.shot_size || cmd.angle || cmd.side || cmd.look_at)
    let position = base.position
    if (move) {
      const fit = targetId ? this.groupFit(targetId, shot, side) : undefined
      const d = fit === undefined ? DISTANCE[shot] : Math.max(DISTANCE[shot], fit)
      const dir = side === 'front' ? { x: 0, z: 1 } : side === 'back' ? { x: 0, z: -1 } : side === 'left' ? { x: -1, z: 0 } : { x: 1, z: 0 }
      const y = angle === 'bird_eye' ? target.y + Math.max(5, 0.8 * d) : angle === 'worm_eye' ? Math.max(0.25, target.y - 1) : angle === 'over_shoulder' ? target.y + 0.55 : target.y + 0.25
      const lateral = angle === 'over_shoulder' ? Math.min(1, 0.2 * d) : 0
      position = rv({ x: target.x + dir.x * d + (side === 'front' || side === 'back' ? lateral : 0), y, z: target.z + dir.z * d })
    }
    return {
      ...base,
      position,
      cameraQuaternion: undefined,
      lookAtTarget: targetId,
      lookAt: rv(target),
      cameraRotation: lookAtRotation(position, target),
      fov: cmd.fov ?? (cmd.shot_size ? SHOT_FOV[shot] : base.fov),
    }
  }

  groupMembers(refs: string[], i: number): Group['members'] {
    const list = refs.map((r) => this.resolve(r, i, MEMBER_KINDS))
    if (new Set(list.map((m) => m.id)).size !== list.length) throw new DirectorError('invalid_command', 'Group members must resolve to distinct entities.', i)
    const grouped = new Set(this.c.characterGroups.flatMap((g) => g.members.map((m) => m.id)))
    const taken = list.find((m) => grouped.has(m.id))
    if (taken) throw new DirectorError('invalid_command', `Entity "${taken.id}" already belongs to a group.`, i)
    return list as Group['members']
  }

  run(cmd: Command, i: number) {
    if (cmd.op === 'read') return
    if (cmd.op === 'capture') return void this.outputPlans.push({ op: 'capture', commandIndex: i, cameraId: this.captureCamera(cmd, i), views: cmd.views!, aspectRatio: cmd.aspect_ratio! })
    if (cmd.op === 'record') {
      if (cmd.continue_from) this.external(cmd.continue_from, 'video', i)
      return void this.outputPlans.push({ op: 'record', commandIndex: i, aspectRatio: cmd.aspect_ratio!, resolution: cmd.resolution!, continueFrom: cmd.continue_from })
    }
    this.mutated = true
    const c = this.c
    switch (cmd.op) {
      case 'add_character': {
        const body = cmd.body ?? 'mannequin'
        const position = stageToWorld(cmd.at!)
        const wolf = body === 'wolf'
        const pose = (cmd.pose ?? 'stand') as PoseId
        const character: Character = {
          id: this.claim(cmd.ref!, 'character', i), label: cmd.ref!, color: cmd.color ?? (wolf ? '#6F7680' : CHARACTER_COLORS[c.characters.length % CHARACTER_COLORS.length]),
          bodyType: 'mannequin', pose, jointAngles: poseAngles(pose), position, rotation: facingRotation(position, cmd.facing ?? 'camera', this.mainCameraPos()),
          scale: { x: 1, y: 1, z: 1 }, uniformScale: cmd.scale ?? 1, shadowEnabled: false, visible: true, locked: false, panoramaGroundSnapEnabled: false, useMannequin: false,
          ...bodyPatch(body),
        }
        c.characters.push(character)
        this.touched.add(character.id)
        break
      }
      case 'add_prop': {
        const prop: Prop = {
          id: this.claim(cmd.ref!, 'prop', i), label: cmd.ref!, assetId: ASSET_IDS[cmd.asset!] ?? (cmd.asset as PropAssetId), position: stageToWorld(cmd.at!),
          rotation: { x: 0, y: r3(cmd.rotation_deg ?? 0), z: 0 }, scale: { x: 1, y: 1, z: 1 }, uniformScale: cmd.scale ?? 1, color: cmd.color ?? '#d7e7ff', visible: true, locked: false,
          ...(cmd.image_ref ? { imageUrl: this.external(cmd.image_ref, 'image', i).url } : {}),
        }
        c.props.push(prop)
        this.touched.add(prop.id)
        break
      }
      case 'add_camera': {
        const id = this.claim(cmd.ref!, 'camera', i)
        c.cameras.push({ ...this.placeCamera(cmd, i), id, label: cmd.ref! })
        break
      }
      case 'add_empty_object':
        c.emptyObjects.push({ id: this.claim(cmd.ref!, 'emptyObject', i), label: cmd.ref!, position: stageToWorld(cmd.at!), visible: true, locked: false })
        break
      case 'add_group': {
        const members = this.groupMembers(cmd.members!, i)
        c.characterGroups.push({ id: this.claim(cmd.ref!, 'group', i), label: cmd.ref!, members, characterIds: members.filter((m) => m.kind === 'character').map((m) => m.id) })
        break
      }
      case 'update': return this.update(cmd, i)
      case 'remove': return this.remove(cmd, i)
      case 'set_environment':
        c.environment = { ...c.environment, ...(cmd.sky_color ? { skyColor: cmd.sky_color } : {}), ...(cmd.panorama_ref ? { panoramaUrl: this.external(cmd.panorama_ref, 'image', i).url } : {}) }
        break
      case 'set_duration':
        c.animation.duration = cmd.seconds!
        this.durationIndex = i
        break
      case 'animate_character': return this.animateCharacter(cmd, i)
      case 'animate_camera': return this.animateCamera(cmd, i)
    }
  }

  captureCamera(cmd: Command, i: number): string {
    if (cmd.ref) return this.resolve(cmd.ref, i, 'camera').id
    const tl = this.c.animation
    const active = tl.cameraTracks.find((tr) => tr.id === tl.activeCameraTrackId)
    if (active?.targetId && this.c.cameras.some((cam) => cam.id === active.targetId)) return active.targetId
    const first = this.c.cameras[0]
    if (!first) throw new DirectorError('invalid_command', 'capture requires an available Director camera.', i)
    return first.id
  }

  update(cmd: Command, i: number) {
    const hit = this.resolve(cmd.ref!, i)
    const field = Object.entries(cmd).filter(([k, v]) => k !== 'op' && k !== 'ref' && v !== undefined).map(([k]) => k).find((k) => !KIND_FIELDS[hit.kind].includes(k))
    if (field) throw new DirectorError('wrong_ref_type', `${field} cannot update a ${hit.kind}.`, i)
    const c = this.c
    if (cmd.at && (hit.kind === 'character' || hit.kind === 'prop')) this.touched.add(hit.id)
    if (hit.kind === 'character') {
      const k = c.characters.findIndex((e) => e.id === hit.id)
      let ch = c.characters[k]
      if (cmd.body) ch = { ...ch, ...bodyPatch(cmd.body) }
      const position = cmd.at ? stageToWorld(cmd.at) : ch.position
      c.characters[k] = {
        ...ch, position, rotation: cmd.facing ? facingRotation(position, cmd.facing, this.mainCameraPos()) : ch.rotation,
        pose: (cmd.pose as PoseId) ?? ch.pose, jointAngles: cmd.pose ? poseAngles(cmd.pose) : ch.jointAngles, uniformScale: cmd.scale ?? ch.uniformScale, color: cmd.color ?? ch.color,
      }
    } else if (hit.kind === 'prop') {
      const k = c.props.findIndex((e) => e.id === hit.id)
      const p = c.props[k]
      const asset = cmd.asset ? ASSET_IDS[cmd.asset] ?? (cmd.asset as PropAssetId) : p.assetId
      if (cmd.image_ref && asset !== 'image_board') throw new DirectorError('invalid_command', 'image_ref is only valid when the prop is image_board.', i)
      const imageUrl = cmd.image_ref ? this.external(cmd.image_ref, 'image', i).url : asset === 'image_board' ? p.imageUrl : undefined
      if (asset === 'image_board' && !imageUrl) throw new DirectorError('invalid_command', 'Changing a prop to image_board requires image_ref.', i)
      c.props[k] = {
        ...p, assetId: asset, position: cmd.at ? stageToWorld(cmd.at) : p.position, rotation: cmd.rotation_deg !== undefined ? { ...p.rotation, y: r3(cmd.rotation_deg) } : p.rotation,
        uniformScale: cmd.scale ?? p.uniformScale, color: cmd.color ?? p.color, imageUrl,
      }
    } else if (hit.kind === 'camera') {
      const k = c.cameras.findIndex((e) => e.id === hit.id)
      c.cameras[k] = this.placeCamera(cmd, i, c.cameras[k])
    } else if (hit.kind === 'emptyObject') {
      const k = c.emptyObjects.findIndex((e) => e.id === hit.id)
      c.emptyObjects[k] = { ...c.emptyObjects[k], position: stageToWorld(cmd.at!) }
    } else {
      const k = c.characterGroups.findIndex((g) => g.id === hit.id)
      const group = c.characterGroups[k]
      const before = c.characterGroups
      c.characterGroups = before.filter((g) => g.id !== hit.id)
      try {
        const members = this.groupMembers(cmd.members!, i)
        c.characterGroups = [...c.characterGroups, { ...group, members, characterIds: members.filter((m) => m.kind === 'character').map((m) => m.id) }]
      } catch (e) {
        c.characterGroups = before
        throw e
      }
    }
  }

  remove(cmd: Command, i: number) {
    const hit = this.resolve(cmd.ref!, i)
    if (hit.kind === 'camera' && (hit.id === MAIN_CAMERA_ID || this.c.cameras[0]?.id === hit.id)) throw new DirectorError('protected_entity', 'The Director main camera cannot be removed.', i)
    const groups = new Set(this.c.characterGroups.map((g) => g.id))
    this.c = removeEntities(this.c, [hit.id])
    this.removed.add(hit.id)
    for (const id of groups) if (!this.c.characterGroups.some((g) => g.id === id)) this.removed.add(id)
    const temp = this.temps.get(cmd.ref!)
    if (temp) temp.removed = true
    this.c.animation = { ...this.c.animation, groupTracks: this.c.animation.groupTracks.filter((tr) => !this.removed.has(tr.targetId)) }
  }

  animateCharacter(cmd: Command, i: number) {
    const id = this.resolve(cmd.ref!, i, 'character').id
    const ch = this.c.characters.find((e) => e.id === id)!
    const tl = this.c.animation
    const existing = tl.characterTracks.find((tr) => tr.targetId === id)
    const keys = cmd.keyframes as CharacterKey[]
    let transform: TransformKey[] = []
    const poses: { time: number; jointAngles: Character['jointAngles'] }[] = []
    for (const k of keys) {
      this.timed.push({ time: k.at_sec, index: i })
      const position = k.at ? stageToWorld(k.at) : undefined
      const rotation = k.facing ? facingRotation(position ?? ch.position, k.facing, this.mainCameraPos()) : undefined
      if (position || rotation) transform = upsertKey(transform, { time: k.at_sec, position, rotation })
      if (k.pose) poses.push({ time: k.at_sec, jointAngles: poseAngles(k.pose) })
    }
    let [start, end] = [Math.min(...keys.map((k) => k.at_sec)), Math.max(...keys.map((k) => k.at_sec))]
    if (end <= start) [start, end] = [0, tl.duration]
    if (cmd.path) {
      const placed = transform.filter((k) => k.position)
      const origin = placed[0]?.position ?? ch.position
      const second = placed[1]?.position
      const yaw = (ch.rotation.y * Math.PI) / 180
      const dir = second ? { x: second.x - origin.x, y: 0, z: second.z - origin.z } : { x: Math.sin(yaw), y: 0, z: Math.cos(yaw) }
      const anchors = shapePoints(cmd.path as PathShape, origin, origin, dir).map((p) => p.anchor)
      anchors.forEach((p, j) => {
        const time = r3(start + ((end - start) * j) / Math.max(1, anchors.length - 1))
        transform = upsertKey(transform, { time, position: rv(p) })
        this.timed.push({ time, index: i })
      })
    }
    const track = {
      id: existing?.id ?? newId(), targetId: id, transformKeyframes: transform, poseKeyframes: poses.sort((a, b) => a.time - b.time),
      motionClips: cmd.walk_cycle ? [{ id: newId(), motion: 'walk' as const, start, end }] : [], autoWalk: cmd.walk_cycle === true,
      interpolation: cmd.path === 'ring' ? ('catmullRom' as const) : ('linear' as const),
    }
    tl.characterTracks = existing ? tl.characterTracks.map((tr) => (tr.id === existing.id ? track : tr)) : [...tl.characterTracks, track]
  }

  activeTrack(): CameraTrack {
    const tl = this.c.animation
    const main = this.c.cameras.find((cam) => cam.id === MAIN_CAMERA_ID) ?? this.c.cameras[0]
    let track = tl.cameraTracks.find((tr) => tr.id === tl.activeCameraTrackId) ?? tl.cameraTracks[0]
    if (!track) {
      const taken = tl.cameraTracks.some((tr) => tr.id === MAIN_CAMERA_TRACK_ID)
      track = { id: taken ? newId() : MAIN_CAMERA_TRACK_ID, name: 'agent-camera', targetId: main.id, keyframes: [], interpolation: 'linear' }
      tl.cameraTracks.push(track)
    }
    track.targetId = main.id
    tl.activeCameraTrackId = track.id
    return track
  }

  animateCamera(cmd: Command, i: number) {
    const camId = this.resolve(cmd.ref!, i, 'camera').id
    const cam = this.c.cameras.find((e) => e.id === camId)!
    const track = this.activeTrack()
    let keys: CameraKey[] = cmd.keyframes?.length ? [] : [...track.keyframes]
    let interpolation = track.interpolation
    const poseAt = (time: number) => {
      const before = keys.filter((k) => k.time <= time).sort((a, b) => b.time - a.time)
      return {
        position: { ...(before.find((k) => k.position)?.position ?? cam.position) },
        lookAt: { ...(before.find((k) => k.lookAt)?.lookAt ?? cam.lookAt) },
        fov: before.find((k) => k.fov !== undefined)?.fov ?? cam.fov,
      }
    }
    for (const k of (cmd.keyframes ?? []) as CameraKeyCmd[]) {
      this.timed.push({ time: k.at_sec, index: i })
      const placed = this.placeCamera({ shot_size: k.shot_size, angle: k.angle, look_at: k.look_at, fov: k.fov }, i, { ...cam, ...poseAt(k.at_sec) })
      keys = upsertKey(keys, { time: k.at_sec, position: placed.position, lookAt: placed.lookAt, fov: placed.fov })
    }
    for (const m of cmd.moves ?? []) {
      this.timed.push({ time: m.from_sec, index: i }, { time: m.to_sec, index: i })
      const start = poseAt(m.from_sec)
      const followId = m.follow ? this.resolve(m.follow, i, 'character').id : undefined
      const head = (time: number) => {
        const sampled = sampleComposition(this.c, time).characters.find((e) => e.id === followId)!
        return { x: sampled.position.x, y: sampled.position.y + 1.2, z: sampled.position.z }
      }
      const anchor = followId ? head(m.from_sec) : undefined
      if (anchor) start.lookAt = anchor
      const move = cameraMove(MOVE_IDS[m.preset], start, m.from_sec, m.to_sec - m.from_sec, () => ({ position: start.lookAt, yaw: 0 }))
      for (const k of move.keyframes) {
        if (!anchor) keys = upsertKey(keys, k)
        else {
          const h = head(k.time)
          keys = upsertKey(keys, { ...k, position: rv({ x: k.position!.x + h.x - anchor.x, y: k.position!.y + h.y - anchor.y, z: k.position!.z + h.z - anchor.z }), lookAt: rv(h) })
        }
      }
      interpolation = move.interpolation
    }
    track.keyframes = keys
    track.interpolation = interpolation
  }

  finish(): Compiled {
    const tl = this.c.animation
    const late = this.timed.find((v) => v.time > tl.duration + 1e-3)
    if (late) throw new DirectorError('keyframe_out_of_range', `A keyframe at ${late.time}s exceeds the final ${tl.duration}s duration.`, late.index)
    const bad = timelineTimes(tl).find((t) => t > tl.duration + 1e-3 || t < 0)
    if (bad !== undefined) throw new DirectorError('keyframe_out_of_range', `Existing timeline data at ${bad}s does not fit the final ${tl.duration}s duration.`, this.durationIndex ?? 0)
    return {
      composition: this.c,
      refIds: Object.fromEntries([...this.temps].map(([ref, v]) => [ref, v.id])),
      outputPlans: this.outputPlans,
      hasSceneMutations: this.mutated,
      warnings: this.overlaps(),
    }
  }

  overlaps(): string[] {
    if (!this.touched.size) return []
    const bodies = [
      ...this.c.characters.map((e) => ({
        id: e.id,
        label: e.label || e.id,
        kind: 'character',
        asset: undefined as PropAssetId | undefined,
        position: e.position,
        radius: 0.4 * (e.uniformScale ?? 1),
      })),
      ...this.c.props.filter((p) => !FLAT.has(p.assetId)).map((p) => ({
        id: p.id,
        label: p.label || p.id,
        kind: 'prop',
        asset: p.assetId,
        position: p.position,
        radius: (RADIUS[p.assetId] ?? 0.5) * (p.uniformScale ?? 1),
      })),
    ]
    const out: string[] = []
    for (let a = 0; a < bodies.length && out.length < 5; a++) {
      for (let b = a + 1; b < bodies.length && out.length < 5; b++) {
        const [p, q] = [bodies[a], bodies[b]]
        if ((!this.touched.has(p.id) && !this.touched.has(q.id)) || (p.kind === 'prop' && q.kind === 'prop')) continue
        const prop = p.kind === 'prop' ? p : q.kind === 'prop' ? q : undefined
        if (prop?.asset && SEATS.has(prop.asset)) continue
        const d = Math.hypot(p.position.x - q.position.x, p.position.z - q.position.z)
        if (d >= (p.radius + q.radius) * 0.75) continue
        const who = !prop ? `characters "${p.label}" and "${q.label}"` : `character "${(p.kind === 'character' ? p : q).label}" and prop "${prop.label}"`
        out.push(
          `Placement overlap: ${who} are ~${r3(d)} world units apart but their bodies span ~${r3(p.radius + q.radius)} — they will visibly intersect. `
            + 'Respace with update ops (keep >= 0.25 stage units between entity centers).',
        )
      }
    }
    return out
  }
}

export function compile(args: Args, composition: Composition, media: Record<string, Media>): Compiled {
  const compiler = new Compiler(composition, media)
  args.commands.forEach((cmd, i) => {
    if (cmd.from_ref) throw new DirectorError('unsupported', `SAM character reconstruction is unavailable for "${cmd.from_ref}".`, i)
    compiler.run(cmd, i)
  })
  return compiler.finish()
}
