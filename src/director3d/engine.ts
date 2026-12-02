import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'

import { canvasBlob } from '../platform/media'
import { PanoramaSky } from '../three/panoramaSky'
import { disposeObject } from '../three/dispose'
import { frameNdc } from '../three/letterbox'
import { acquireRenderer, releaseRenderer } from '../three/renderer'
import { RenderLoop, WatchedSet } from '../three/renderLoop'
import { SpaceController } from '../three/space'
import { SplatSpace } from '../three/splat'
import { CanvasCopy, devicePixels, fitRenderer } from '../three/view'
import { cameraAt, type ScenePose } from './cameraPose'
import { showView } from './editorView'
import { frameIn } from './framing'
import { Gizmo, type TransformChange, type TransformMode } from './gizmo'
import { groundMoves } from './ground'
import { arrived } from './loaders'
import { pickable } from './selection'
import { SceneLights } from './lighting'
import { HELPER_LAYER } from './markers'
import { DEFAULT_SKY, type Composition, type JointAngles, type Vec3 } from './model'

/** The director's own view starts above, behind and to the side of the main camera, so the camera and the cone it sees show in the scene. */
import { groundSet } from './stage'
import { SceneSync } from './sync'

export { HELPER_LAYER } from './markers'
export type { TransformChange, TransformMode } from './gizmo'

export type ViewMode = { kind: 'director' } | { kind: 'camera'; id: string }
export type Sampler = (c: Composition, time: number) => Composition
export interface DrivenPose { position: Vec3; quaternion: [number, number, number, number]; fov: number }
export type ShotSource = string | ScenePose
export type Overlay = 'none' | 'labels' | 'film'

export interface EngineEvents {
  pick: (id: string | null, additive: boolean) => void
  pickMember: (id: string) => void
  transform: (changes: TransformChange[], transient: boolean) => void
  view: () => void
  modelFailed: () => void
}

export function shotSize(aspect: number | null): { width: number; height: number } {
  const ar = aspect ?? 16 / 9
  const width = Math.round(1280 * Math.min(ar, 2))
  return { width, height: Math.round(width / ar) }
}

const FLY_KEYS = new Set(['w', 'a', 's', 'd', 'q', 'e'])
const r3 = (n: number) => Math.round(n * 1000) / 1000
const plain = (v: THREE.Vector3): Vec3 => ({ x: r3(v.x), y: r3(v.y), z: r3(v.z) })

export class DirectorEngine {
  readonly renderer = acquireRenderer()
  private screen = new CanvasCopy()
  readonly canvas = this.screen.canvas
  private shot = new CanvasCopy()
  private ratio = Math.min(devicePixelRatio, 2)
  readonly scene = new THREE.Scene()
  readonly root = new THREE.Group()
  readonly editorCamera = new THREE.PerspectiveCamera(50, 1, 0.1, 2000)
  readonly controls: OrbitControls
  readonly sync: SceneSync
  readonly gizmo: Gizmo
  private loop = new RenderLoop((dt) => this.tick(dt))
  readonly invalidate = this.loop.wake
  readonly keys = new WatchedSet<string>(this.invalidate)
  readonly frameHooks = new WatchedSet<(dt: number) => void>(this.invalidate)
  readonly onTurn = new Set<() => void>()
  private facing = new THREE.Quaternion()
  private resize = new ResizeObserver(this.invalidate)
  private driven: DrivenPose | null = null
  fast = false
  sampler: Sampler | null = null
  private time = 0
  private composition: Composition | null = null
  private events: Partial<EngineEvents>
  private host: HTMLElement
  private sky: PanoramaSky
  private lights: SceneLights
  private skyHolder = new THREE.Group()
  private ground: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshStandardMaterial>
  private grid: THREE.GridHelper
  private axes: THREE.Group
  private space: THREE.Object3D | null = null
  private spaceView = new SpaceController(this)
  readonly splat: SplatSpace
  private view: ViewMode = { kind: 'director' }
  private aspect: number | null = null
  private selection: string[] = []
  private down: { x: number; y: number } | null = null
  private mode: TransformMode = 'translate'
  private dragFrom = new Map<string, Vec3>()

  constructor(host: HTMLElement, events: Partial<EngineEvents> = {}) {
    this.host = host
    this.events = events
    host.appendChild(this.canvas)
    this.scene.background = new THREE.Color(DEFAULT_SKY)
    this.root.name = 'SceneContentRoot'
    this.scene.add(this.root, this.skyHolder)
    this.sky = new PanoramaSky(this.skyHolder, this.changed)
    this.lights = new SceneLights(this.scene)
    ;({ ground: this.ground, grid: this.grid, axes: this.axes } = groundSet())
    this.root.add(this.ground, this.grid, this.axes)
    this.editorCamera.layers.enable(HELPER_LAYER)
    this.controls = new OrbitControls(this.editorCamera, this.canvas)
    this.controls.enableDamping = true
    this.controls.dampingFactor = 0.08
    this.controls.addEventListener('change', this.changed)
    this.sync = new SceneSync(this.root, this.changed, () => this.events.modelFailed?.())
    this.splat = new SplatSpace(this.scene, this.root, this.renderer, this.changed)
    this.gizmo = new Gizmo(
      this.editorCamera,
      this.canvas,
      this.root,
      (changes, transient) => this.events.transform?.(this.grounded(changes), transient),
      (on) => this.dragStarted(on),
    )
    this.gizmo.controls.addEventListener('change', this.invalidate)
    this.scene.add(this.gizmo.helper)
    this.resetView()
    const canvas = this.canvas
    canvas.addEventListener('pointerdown', this.onDown)
    canvas.addEventListener('pointerup', this.onUp)
    canvas.addEventListener('dblclick', this.onDouble)
    this.resize.observe(host)
    arrived.add(this.invalidate)
    this.invalidate()
  }

  private changed = () => {
    this.invalidate()
    this.events.view?.()
  }

  private get scale() {
    return this.composition?.environment.sceneScale ?? 3
  }

  private toWorld(v: Vec3) {
    return this.root.localToWorld(new THREE.Vector3(v.x, v.y, v.z))
  }

  private toLocal(v: THREE.Vector3): Vec3 {
    return plain(this.root.worldToLocal(v.clone()))
  }

  applyComposition(c: Composition) {
    const first = !this.composition
    this.composition = c
    const env = c.environment
    this.root.scale.setScalar(env.sceneScale)
    this.root.position.set(env.sceneTranslation.x, env.sceneTranslation.y, env.sceneTranslation.z)
    this.root.rotation.set(...([env.sceneRotation.x, env.sceneRotation.y, env.sceneRotation.z].map((d) => THREE.MathUtils.degToRad(d)) as [number, number, number]))
    this.root.updateMatrixWorld(true)
    ;(this.scene.background as THREE.Color).set(env.skyColor || DEFAULT_SKY)
    this.lights.apply(env.lighting)
    this.ground.visible = this.grid.visible = this.axes.visible = env.groundVisible
    this.ground.material.opacity = env.groundOpacity
    this.ground.position.y = this.grid.position.y = this.axes.position.y = env.groundHeight
    this.sky.set(env.panoramaUrl, env.panoramaRotationY, env.panoramaRadius)
    const space = env.space
    void this.spaceView.sync(space?.kind === 'mesh' ? space : undefined)
    if (space?.kind === 'splat') {
      void this.splat.attach('view')
      void this.splat.load(space.url, space.name, space.shDegree)
      this.splat.setTransform(space.position, space.rotation, space.scale)
    } else this.splat.unload()
    this.sync.aspect = this.frameAspect()
    this.sync.apply(this.sampler ? this.sampler(c, this.time) : c)
    if (first) this.resetView()
    this.attachGizmo()
    if (this.view.kind === 'camera' && !this.gizmo.dragging) this.lookThrough(this.view.id)
    this.invalidate()
  }

  setSnap(on: boolean) {
    this.gizmo.setSnap(on)
  }

  setLabels(on: boolean) {
    this.sync.setLabels(on)
    this.invalidate()
  }

  setPose(id: string, angles: JointAngles) {
    this.sync.setPose(id, angles)
    this.invalidate()
  }

  showJoints(id: string | null) {
    this.sync.showJoints(id)
    this.invalidate()
  }

  setSelection(ids: string[]) {
    this.selection = ids
    this.sync.setSelected(ids)
    this.attachGizmo()
    this.invalidate()
  }

  private locked(id: string) {
    const c = this.composition
    return !!c && [...c.characters, ...c.props, ...c.cameras, ...c.emptyObjects].some((e) => e.id === id && e.locked)
  }

  private attachGizmo() {
    const ids = this.selection.filter((id) => !(this.view.kind === 'camera' && this.view.id === id))
    const free = ids.length > 1 && ids.some((id) => this.locked(id)) ? [] : ids.filter((id) => !this.locked(id))
    this.gizmo.attach(free.map((id) => ({ id, object: this.sync.objectOf(id)! })).filter((o) => o.object))
  }

  setTransformMode(mode: TransformMode) {
    this.mode = mode
    this.gizmo.setMode(mode)
    this.invalidate()
  }

  setView(mode: ViewMode) {
    if (mode.kind === this.view.kind && (mode.kind === 'director' || mode.id === (this.view as { id: string }).id)) return
    this.view = mode
    const free = mode.kind === 'director'
    Object.assign(this.controls, { enableDamping: free, enableRotate: free, enableZoom: free, enablePan: free })
    // back in director view the editor camera stays where the camera was, with its FOV, as in the original
    if (mode.kind === 'camera') this.lookThrough(mode.id)
    this.editorCamera.layers[mode.kind === 'camera' ? 'disable' : 'enable'](HELPER_LAYER)
    this.attachGizmo()
    this.invalidate()
  }

  private lookThrough(id: string) {
    const entry = this.sync.cameras.get(id)
    const cam = this.composition?.cameras.find((e) => e.id === id)
    if (!entry || !cam) return
    entry.group.updateMatrixWorld(true)
    const position = entry.group.getWorldPosition(new THREE.Vector3())
    const forward = new THREE.Vector3(0, 0, -1).applyQuaternion(entry.group.getWorldQuaternion(new THREE.Quaternion()))
    const distance = Math.max(position.distanceTo(this.toWorld(cam.lookAt)), 1)
    this.editorCamera.position.copy(position)
    this.controls.target.copy(position.clone().add(forward.multiplyScalar(distance)))
    this.editorCamera.fov = cam.fov
    this.editorCamera.updateProjectionMatrix()
    this.controls.update()
  }

  setAspect(ratio: number | null) {
    if (ratio === this.aspect) return
    this.aspect = ratio
    this.sync.aspect = this.frameAspect()
    if (this.composition) this.sync.apply(this.composition)
    this.invalidate()
  }

  private frameAspect() {
    return this.aspect ?? this.host.clientWidth / Math.max(this.host.clientHeight, 1)
  }

  private resetView() {
    showView(this, 'start')
    this.controls.minDistance = 1
    this.controls.maxDistance = 60 * Math.max(this.scale / 3, 1)
    this.controls.update()
  }

  viewCamera(): { position: Vec3; lookAt: Vec3; fov: number } {
    return { position: this.toLocal(this.editorCamera.position), lookAt: this.toLocal(this.controls.target), fov: Math.round(this.editorCamera.fov * 10) / 10 }
  }

  guideRect() {
    return frameIn(this.host.clientWidth, this.host.clientHeight, this.aspect)
  }

  sampleAt(time: number) {
    this.time = time
    if (this.composition) this.applyComposition(this.composition)
  }

  private shotCamera(from: ShotSource, width: number, height: number): THREE.PerspectiveCamera {
    let camera: THREE.PerspectiveCamera
    if (typeof from === 'string') {
      const source = this.sync.cameras.get(from)?.camera ?? this.editorCamera
      camera = source.clone()
      source.getWorldPosition(camera.position)
      source.getWorldQuaternion(camera.quaternion)
    } else camera = cameraAt(from, this.root)
    camera.aspect = width / height
    camera.layers.set(0)
    camera.updateProjectionMatrix()
    camera.updateMatrixWorld(true)
    return camera
  }

  async prepareShot(from: ShotSource, width: number, height: number) {
    if (!this.splat.active) return
    const camera = this.shotCamera(from, width, height)
    await this.splat.settle('shot', camera)
  }

  /** Shots keep the name labels and leave out the grid and the ground axes, the film keeps both, as the original; `none` is for our own passes. */
  renderCamera(from: ShotSource, width: number, height: number, overlay: Overlay = 'labels'): HTMLCanvasElement {
    const camera = this.shotCamera(from, width, height)
    const r = this.renderer
    const labels = this.sync.labels
    const guides = [this.gizmo.helper, this.grid, this.axes]
    const shown = guides.map((o) => o.visible)
    this.sync.setLabels(labels && overlay !== 'none')
    this.gizmo.helper.visible = false
    this.grid.visible = shown[1] && overlay === 'film'
    this.axes.visible = shown[2] && overlay === 'film'
    fitRenderer(r, width, height)
    r.setScissorTest(false)
    r.setViewport(0, 0, width, height)
    this.splat.use('shot')
    r.render(this.scene, camera)
    this.splat.use('view')
    guides.forEach((o, i) => { o.visible = shown[i] })
    this.sync.setLabels(labels)
    return this.shot.copy(r.domElement, width, height)
  }

  async renderImage(from: ShotSource, width: number, height: number, overlay: Overlay = 'labels'): Promise<Blob> {
    await this.prepareShot(from, width, height)
    return canvasBlob(this.renderCamera(from, width, height, overlay), 'image/jpeg', 0.92)
  }

  captureFrame(time: number, cameraId: string, width: number, height: number): HTMLCanvasElement {
    this.sampleAt(time)
    return this.renderCamera(cameraId, width, height)
  }

  objectOf(id: string): THREE.Object3D | null {
    return this.sync.characters.get(id)?.rig?.model ?? null
  }

  async whenLoaded(): Promise<void> {
    await Promise.all(this.sync.loading)
  }

  setPanorama(url: string, rotationY: number, radius: number) {
    this.sky.set(url, rotationY, radius)
    this.invalidate()
  }

  setSpace(object: THREE.Object3D | null) {
    this.space?.removeFromParent()
    this.space = object
    if (object) this.root.add(object)
    this.skyHolder.visible = !object
    this.invalidate()
  }

  private dragStarted(on: boolean) {
    this.controls.enabled = !on
    if (!on) return
    const axis = this.gizmo.controls.axis
    const across = this.mode === 'translate' && !!axis && !axis.includes('Y')
    this.dragFrom = new Map(across ? this.selection.flatMap((id) => {
      const o = this.sync.objectOf(id)
      return o ? [[id, plain(o.position)] as const] : []
    }) : [])
  }

  private grounded(changes: TransformChange[]): TransformChange[] {
    const c = this.composition
    return c && this.dragFrom.size ? groundMoves(c, changes, (x, z, y) => this.groundAt(x, z, y), (id) => this.dragFrom.get(id)) : changes
  }

  groundAt(x: number, z: number, y = 0): number | null {
    return this.splat.active ? this.splat.groundAt(x, z) : this.spaceView.groundAt(x, z, y)
  }

  ndc(clientX: number, clientY: number): THREE.Vector2 {
    const { x, y } = frameNdc(clientX, clientY, this.canvas.getBoundingClientRect(), this.frameRect())
    return new THREE.Vector2(x, y)
  }

  groundPoint(clientX: number, clientY: number): Vec3 | null {
    const ray = new THREE.Raycaster()
    ray.setFromCamera(this.ndc(clientX, clientY), this.editorCamera)
    const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0).applyMatrix4(this.ground.matrixWorld)
    const hit = ray.ray.intersectPlane(plane, new THREE.Vector3())
    if (!hit) return null
    const p = this.toLocal(hit)
    const y = this.composition?.environment.space?.groundSnap ? this.groundAt(p.x, p.z, p.y) : null
    return y === null ? p : { ...p, y: r3(y) }
  }

  centerPoint(): Vec3 {
    const rect = this.canvas.getBoundingClientRect()
    return this.groundPoint(rect.left + rect.width / 2, rect.top + rect.height / 2) ?? { x: 0, y: 0, z: 0 }
  }

  private pick(clientX: number, clientY: number): string | null {
    const ray = new THREE.Raycaster()
    ray.near = 0.5
    ray.layers.enable(HELPER_LAYER)
    ray.setFromCamera(this.ndc(clientX, clientY), this.editorCamera)
    const c = this.composition
    const hits = ray.intersectObjects(this.root.children.filter((o) => o.userData.entityId && o.visible && c && pickable(c, o.userData.entityId, this.view.kind === 'camera')), true)
    for (const hit of hits) {
      if (hit.object instanceof THREE.Sprite || !hit.object.visible) continue
      let o: THREE.Object3D | null = hit.object
      while (o && !o.userData.entityId) o = o.parent
      if (o) return o.userData.entityId
    }
    return null
  }

  private onDown = (e: PointerEvent) => {
    this.down = { x: e.clientX, y: e.clientY }
  }

  private onUp = (e: PointerEvent) => {
    const d = this.down
    this.down = null
    if (!d || this.gizmo.dragging || e.button !== 0 || Math.hypot(e.clientX - d.x, e.clientY - d.y) > 4) return
    this.events.pick?.(this.pick(e.clientX, e.clientY), e.shiftKey || e.ctrlKey || e.metaKey)
  }

  private onDouble = (e: MouseEvent) => {
    const id = this.gizmo.dragging ? null : this.pick(e.clientX, e.clientY)
    if (id) this.events.pickMember?.(id)
  }

  private flying() {
    return [...this.keys].some((k) => FLY_KEYS.has(k))
  }

  private fly(dt: number) {
    if (!this.flying()) return
    const speed = (this.fast ? 12 : 4) * this.scale * dt
    const forward = new THREE.Vector3()
    this.editorCamera.getWorldDirection(forward)
    const right = new THREE.Vector3().crossVectors(forward, this.editorCamera.up).normalize()
    const move = new THREE.Vector3()
    if (this.keys.has('w')) move.add(forward)
    if (this.keys.has('s')) move.sub(forward)
    if (this.keys.has('d')) move.add(right)
    if (this.keys.has('a')) move.sub(right)
    if (this.keys.has('e')) move.y += 1
    if (this.keys.has('q')) move.y -= 1
    move.multiplyScalar(speed)
    this.editorCamera.position.add(move)
    this.controls.target.add(move)
    this.events.view?.()
  }

  frameRect() {
    return { x: 0, y: 0, width: this.host.clientWidth, height: this.host.clientHeight }
  }

  private render() {
    const { clientWidth: w, clientHeight: h } = this.host
    const r = this.renderer
    const f = this.frameRect()
    const all = devicePixels({ x: 0, y: 0, width: w, height: h }, this.ratio)
    const picture = devicePixels(f, this.ratio)
    const [width, height] = [Math.floor(w * this.ratio), Math.floor(h * this.ratio)]
    fitRenderer(r, width, height)
    r.setScissorTest(true)
    r.setScissor(all.x, all.y, all.width, all.height)
    r.setViewport(all.x, all.y, all.width, all.height)
    r.setClearColor('#000000')
    r.clear()
    r.setScissor(picture.x, picture.y, picture.width, picture.height)
    r.setViewport(picture.x, picture.y, picture.width, picture.height)
    this.editorCamera.aspect = f.width / Math.max(f.height, 1)
    this.editorCamera.updateProjectionMatrix()
    r.render(this.scene, this.editorCamera)
    this.screen.copy(r.domElement, width, height)
  }

  drive(pose: DrivenPose | null) {
    this.driven = pose
    this.controls.enabled = !pose
    this.invalidate()
  }

  private applyDriven(pose: DrivenPose) {
    const cam = this.editorCamera
    cam.position.copy(this.toWorld(pose.position))
    cam.quaternion.copy(this.root.getWorldQuaternion(new THREE.Quaternion())).multiply(new THREE.Quaternion(...pose.quaternion))
    cam.fov = pose.fov
    cam.updateProjectionMatrix()
    this.controls.target.copy(cam.position).add(new THREE.Vector3(0, 0, -10).applyQuaternion(cam.quaternion))
  }

  private tick(dt: number): boolean {
    this.fly(dt)
    for (const hook of this.frameHooks) hook(dt)
    if (this.driven) this.applyDriven(this.driven)
    else this.controls.update()
    this.render()
    if (!this.facing.equals(this.editorCamera.quaternion)) {
      this.facing.copy(this.editorCamera.quaternion)
      for (const turn of this.onTurn) turn()
    }
    return this.flying() || this.frameHooks.size > 0 || !!this.driven
  }

  dispose() {
    this.loop.stop()
    this.resize.disconnect()
    arrived.delete(this.invalidate)
    const canvas = this.canvas
    canvas.removeEventListener('pointerdown', this.onDown)
    canvas.removeEventListener('pointerup', this.onUp)
    canvas.removeEventListener('dblclick', this.onDouble)
    this.gizmo.dispose()
    this.controls.dispose()
    this.sync.dispose()
    this.sky.dispose()
    this.spaceView.dispose()
    this.splat.dispose()
    disposeObject(this.scene)
    releaseRenderer(this.renderer)
    canvas.remove()
  }
}
