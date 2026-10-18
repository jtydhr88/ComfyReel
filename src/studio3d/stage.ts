import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { TransformControls } from 'three/examples/jsm/controls/TransformControls.js'

import { canvasBlob } from '../platform/media'
import { build, cameraPose, seek, type Built } from './build'
import { shotAt, type Spec, type V3 } from './spec'
import type { Waypoint } from './state'
import { createRenderer } from '../three/renderer'

export type StageMode = 'compose' | 'animation'
export type Tool = 'translate' | 'rotate'

export interface StageEvents {
  select: (id: string | null) => void
  moved: (id: string, delta: V3, yaw: number) => void
  movedKey: (waypoint: Waypoint, position: V3) => void
  waypoint: (waypoint: Waypoint) => void
  time: (t: number) => void
}

const MARKER = new THREE.Color('#5aa9ff')
const OUTSIDE = new THREE.Color('#1a1a1a')
const HOME = { position: new THREE.Vector3(16, 11, 20), target: new THREE.Vector3(0, 1, 0) }

function marker() {
  const g = new THREE.Group()
  const mat = new THREE.MeshBasicMaterial({ color: MARKER })
  const body = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.3, 0.5), mat)
  const lens = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.18, 0.25, 12), mat)
  lens.rotation.x = Math.PI / 2
  lens.position.z = -0.35
  g.add(body, lens)
  return g
}

export class StudioStage {
  readonly renderer: THREE.WebGLRenderer
  readonly scene = new THREE.Scene()
  readonly root = new THREE.Group()
  readonly helpers = new THREE.Group()
  readonly editorCamera = new THREE.PerspectiveCamera(50, 1, 0.1, 2000)
  readonly controls: OrbitControls
  readonly gizmo: TransformControls
  built: Built | null = null
  spec: Spec | null = null
  time = 0
  playing = false
  rate = 1
  mode: StageMode = 'compose'
  view: string | null = null
  aspect = 16 / 9
  private host: HTMLElement
  private on: Partial<StageEvents>
  private shots: THREE.WebGLRenderer | null = null
  private selected: string | null = null
  private waypoint: Waypoint | null = null
  private markers = new Map<string, THREE.Group>()
  private down: { x: number; y: number } | null = null
  private before: { position: THREE.Vector3; yaw: number } | null = null
  private loading = 0
  private frame = 0
  private clock = new THREE.Clock()

  constructor(host: HTMLElement, on: Partial<StageEvents>) {
    this.host = host
    this.on = on
    this.renderer = createRenderer({ preserveDrawingBuffer: true })
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 2))
    this.renderer.shadowMap.enabled = true
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap
    host.appendChild(this.renderer.domElement)
    this.scene.add(this.root, this.helpers)
    this.controls = new OrbitControls(this.editorCamera, this.renderer.domElement)
    this.controls.enableDamping = true
    this.controls.dampingFactor = 0.08
    this.controls.maxDistance = 300
    this.home()
    this.gizmo = new TransformControls(this.editorCamera, this.renderer.domElement)
    this.gizmo.addEventListener('dragging-changed', (e) => this.drag(e.value as boolean))
    this.helpers.add(new THREE.GridHelper(200, 200, 0x8a8f96, 0x5d6168), this.gizmo.getHelper())
    const dom = this.renderer.domElement
    dom.addEventListener('pointerdown', (e) => { this.down = { x: e.clientX, y: e.clientY } })
    dom.addEventListener('pointerup', (e) => this.click(e))
    this.loop()
  }

  async load(spec: Spec) {
    const token = ++this.loading
    const built = await build(spec, this.aspect)
    if (token !== this.loading) return null
    if (this.built) this.root.remove(this.built.content)
    this.built = built
    this.spec = spec
    this.root.add(built.content)
    this.scene.background = new THREE.Color(spec.sky)
    this.time = Math.min(this.time, spec.duration)
    this.rebuildMarkers()
    this.seek(this.time)
    this.select(this.selected, this.waypoint)
    return built
  }

  private rebuildMarkers() {
    for (const m of this.markers.values()) this.helpers.remove(m)
    this.markers.clear()
    const { built, spec } = this
    for (const c of spec!.cameras) {
      const points = Array.from({ length: 61 }, (_, i) => new THREE.Vector3(...cameraPose(built!, spec!, c, (i / 60) * spec!.duration).position))
      const keys = c.keyframes.map((k, index) => {
        const d = new THREE.Mesh(new THREE.OctahedronGeometry(0.18), new THREE.MeshBasicMaterial({ color: MARKER }))
        d.position.fromArray(k.position)
        d.userData.waypoint = { camera: c.id, index }
        return d
      })
      const m = marker()
      m.userData.camera = c.id
      const g = new THREE.Group()
      g.add(m, new THREE.Line(new THREE.BufferGeometry().setFromPoints(points), new THREE.LineBasicMaterial({ color: MARKER })), ...keys)
      this.helpers.add(g)
      this.markers.set(c.id, g)
    }
  }

  seek(t: number) {
    if (!this.built || !this.spec) return
    this.time = t
    seek(this.built, this.spec, t)
    for (const [id, g] of this.markers) {
      const cam = this.built.cameras.get(id)!
      g.children[0].position.copy(cam.position)
      g.children[0].quaternion.copy(cam.quaternion)
    }
  }

  sampleAt(t: number) {
    this.seek(t)
  }

  currentCamera(): string | null {
    if (!this.spec) return null
    return this.mode === 'animation' ? shotAt(this.spec, this.time) : this.view
  }

  renderCamera(id: string, width: number, height: number): HTMLCanvasElement {
    this.shots ??= createRenderer({ preserveDrawingBuffer: true })
    this.shots.shadowMap.enabled = true
    this.shots.setPixelRatio(1)
    this.shots.setSize(width, height, false)
    const camera = (this.built?.cameras.get(id) ?? this.editorCamera).clone()
    camera.aspect = width / height
    camera.updateProjectionMatrix()
    this.helpers.visible = false
    this.shots.render(this.scene, camera)
    this.helpers.visible = true
    return this.shots.domElement
  }

  renderImage(id: string, width: number, height: number, type = 'image/jpeg', quality = 0.92): Promise<Blob> {
    const canvas = this.renderCamera(id, width, height)
    return canvasBlob(canvas, type, quality)
  }

  captureFrame(time: number, id: string, width: number, height: number): HTMLCanvasElement {
    this.sampleAt(time)
    return this.renderCamera(id, width, height)
  }

  play(on: boolean) {
    if (on && this.spec && this.time >= this.spec.duration) this.seek(0)
    this.playing = on
  }

  select(id: string | null, waypoint: Waypoint | null = null) {
    this.selected = id
    this.waypoint = waypoint?.camera === id ? waypoint : null
    const key = this.waypoint && this.markers.get(this.waypoint.camera)?.children[2 + this.waypoint.index]
    const node = key || (id ? this.built?.nodes.get(id) ?? this.built?.cameras.get(id) : undefined)
    if (node && this.mode === 'compose') this.gizmo.attach(node)
    else this.gizmo.detach()
  }

  setTool(tool: Tool) {
    this.gizmo.setMode(tool)
    this.gizmo.showX = tool === 'translate'
    this.gizmo.showZ = tool === 'translate'
  }

  focus(id: string) {
    const target = this.built?.nodes.get(id) ?? this.built?.cameras.get(id)
    if (!target) return
    const p = target.getWorldPosition(new THREE.Vector3())
    this.editorCamera.position.add(p.clone().sub(this.controls.target))
    this.controls.target.copy(p)
  }

  home() {
    this.editorCamera.position.copy(HOME.position)
    this.controls.target.copy(HOME.target)
  }

  topView() {
    const reach = this.spec ? Math.max(...this.spec.ground.size) * 0.8 : 40
    this.controls.target.set(0, 0, 0)
    this.editorCamera.position.set(0, reach, 0.01)
  }

  private drag(active: boolean) {
    this.controls.enabled = !active
    const node = this.gizmo.object
    if (!node || !this.selected) return
    if (active) {
      this.before = { position: node.position.clone(), yaw: node.rotation.y }
      return
    }
    if (this.waypoint) return this.on.movedKey?.(this.waypoint, node.position.toArray() as V3)
    const delta = node.position.clone().sub(this.before!.position)
    this.on.moved?.(this.selected, delta.toArray() as V3, THREE.MathUtils.radToDeg(node.rotation.y - this.before!.yaw))
  }

  private click(e: PointerEvent) {
    const d = this.down
    this.down = null
    if (!d || Math.hypot(e.clientX - d.x, e.clientY - d.y) > 4 || this.gizmo.dragging || this.mode !== 'compose' || !this.built) return
    const rect = this.renderer.domElement.getBoundingClientRect()
    const ray = new THREE.Raycaster()
    ray.setFromCamera(
      new THREE.Vector2(((e.clientX - rect.left) / rect.width) * 2 - 1, -((e.clientY - rect.top) / rect.height) * 2 + 1),
      this.view ? this.built.cameras.get(this.view)! : this.editorCamera,
    )
    const keys = this.selected && this.markers.get(this.selected)?.children.slice(2) || []
    const pickable = [...keys, ...this.built.nodes.values(), ...[...this.markers.values()].map((g) => g.children[0])]
    const hit = ray.intersectObjects(pickable, true).find((h) => h.object.visible)
    if (hit?.object.userData.waypoint) return this.on.waypoint?.(hit.object.userData.waypoint)
    let o: THREE.Object3D | null = hit?.object ?? null
    while (o && !o.userData.hf_id && !o.userData.camera) o = o.parent
    this.on.select?.(o ? (o.userData.camera ?? o.userData.hf_id) : null)
  }

  frameRect(w: number, h: number) {
    const fw = Math.min(w * 0.86, h * 0.86 * this.aspect)
    const fh = fw / this.aspect
    return { x: (w - fw) / 2, y: (h - fh) / 2, w: fw, h: fh }
  }

  private render() {
    const { clientWidth: w, clientHeight: h } = this.host
    const r = this.renderer
    r.setSize(w, h, false)
    const id = this.currentCamera()
    const cam = id ? this.built?.cameras.get(id) : undefined
    if (!cam) {
      this.editorCamera.aspect = w / Math.max(h, 1)
      this.editorCamera.updateProjectionMatrix()
      r.render(this.scene, this.editorCamera)
      return
    }
    const f = this.frameRect(w, h)
    r.setScissorTest(false)
    r.setClearColor(OUTSIDE)
    r.clear()
    r.setScissorTest(true)
    r.setViewport(f.x, h - f.y - f.h, f.w, f.h)
    r.setScissor(f.x, h - f.y - f.h, f.w, f.h)
    cam.aspect = this.aspect
    cam.updateProjectionMatrix()
    this.helpers.visible = this.mode === 'compose'
    this.markers.get(id!)!.visible = false
    r.render(this.scene, cam)
    this.markers.get(id!)!.visible = true
    this.helpers.visible = true
    r.setScissorTest(false)
  }

  private loop = () => {
    this.frame = requestAnimationFrame(this.loop)
    const dt = Math.min(this.clock.getDelta(), 0.1)
    if (this.playing && this.spec) {
      const t = this.time + dt * this.rate
      this.seek(Math.min(t, this.spec.duration))
      if (t >= this.spec.duration) this.playing = false
      this.on.time?.(this.time)
    }
    this.controls.update()
    this.render()
  }

  dispose() {
    cancelAnimationFrame(this.frame)
    this.gizmo.dispose()
    this.controls.dispose()
    this.renderer.dispose()
    this.shots?.dispose()
    this.renderer.domElement.remove()
  }
}
