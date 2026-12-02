import * as THREE from 'three'

export const shared = new WeakSet<object>()

const texturesOf = (m: THREE.Material) => Object.values(m).filter((v): v is THREE.Texture => v instanceof THREE.Texture)
const materialsOf = (o: THREE.Object3D) => [(o as THREE.Mesh).material ?? []].flat() as THREE.Material[]
const free = (r: { dispose: () => void }) => {
  if (!shared.has(r)) r.dispose()
}

export function share(object: THREE.Object3D) {
  object.traverse((o) => {
    const mesh = o as THREE.SkinnedMesh
    if (mesh.geometry) shared.add(mesh.geometry)
    if (mesh.isSkinnedMesh) shared.add(mesh.skeleton)
    for (const m of materialsOf(o)) for (const r of [m, ...texturesOf(m)]) shared.add(r)
  })
}

export function disposeObject(object: THREE.Object3D) {
  object.traverse((o) => {
    const mesh = o as THREE.SkinnedMesh
    if ((o as THREE.Light).isLight) (o as THREE.Light).dispose()
    if (mesh.isSkinnedMesh) free(mesh.skeleton)
    if (mesh.geometry && !(o as THREE.Sprite).isSprite) free(mesh.geometry)
    for (const m of materialsOf(o)) for (const r of [...texturesOf(m), m]) free(r)
  })
}
