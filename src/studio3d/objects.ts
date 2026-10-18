import * as THREE from 'three'

import type { SpecObject } from './spec'

const materials = new Map<string, THREE.MeshStandardMaterial>()

function material(color = '#b8b8b8') {
  const c = /^#[0-9a-f]{6}$/i.test(color) ? color : '#b8b8b8'
  if (!materials.has(c)) materials.set(c, new THREE.MeshStandardMaterial({ color: c, roughness: 1, metalness: 0 }))
  return materials.get(c)!
}

function mesh(geometry: THREE.BufferGeometry, color: string | undefined, x = 0, y = 0, z = 0) {
  const m = new THREE.Mesh(geometry, material(color))
  m.position.set(x, y, z)
  m.castShadow = true
  m.receiveShadow = true
  return m
}

const box = (w: number, h: number, d: number, color?: string, x = 0, y = 0, z = 0) => mesh(new THREE.BoxGeometry(w, h, d), color, x, y + h / 2, z)
const cyl = (top: number, bottom: number, h: number, color?: string, x = 0, y = 0, z = 0) => mesh(new THREE.CylinderGeometry(top, bottom, h, 12), color, x, y + h / 2, z)
const ball = (r: number, color?: string, x = 0, y = 0, z = 0) => mesh(new THREE.SphereGeometry(r, 16, 10), color, x, y, z)
const corners = (x: number, z: number) => [[x, z], [-x, z], [x, -z], [-x, -z]]

function scaled(geometry: THREE.BufferGeometry, [w, h, d]: number[], color?: string) {
  const m = mesh(geometry, color, 0, h / 2, 0)
  m.scale.set(w, h, d)
  return m
}

export function buildProp(o: SpecObject): THREE.Group {
  const [w, h, d] = (o.size ?? [1, 1, 1]).map((v) => Math.max(0.02, Math.abs(v)))
  const sized = !!o.size
  const c = o.color
  const g = new THREE.Group()
  switch (o.type) {
    case 'tree': {
      const s = sized ? h / 5 : 1
      g.add(cyl(0.15 * s, 0.22 * s, 2 * s, '#6b4f3a'), mesh(new THREE.ConeGeometry(1.4 * s, 3.2 * s, 10), c ?? '#4f7a46', 0, 3.4 * s))
      break
    }
    case 'bush': g.add(ball(Math.max(w, d) / 2, c ?? '#58804c', 0, h / 2)); break
    case 'rock': g.add(mesh(new THREE.DodecahedronGeometry(Math.max(w, d) / 2), c ?? '#8b8b86', 0, h / 2)); break
    case 'house': case 'building': {
      const [bw, bh, bd] = sized ? [w, h, d] : [6, 4, 5]
      const pitch = Math.min(bw, bd) * 0.45
      const roof = mesh(new THREE.ConeGeometry(Math.hypot(bw, bd) / 2, pitch, 4), '#7a4a3a', 0, bh + pitch / 2)
      roof.rotation.y = Math.PI / 4
      roof.scale.set(1, 1, bd / bw)
      g.add(box(bw, bh, bd, c ?? '#cfc6b4'), roof, box(bw * 0.18, bh * 0.45, 0.05, '#4b3a2c', 0, 0, bd / 2 + 0.03))
      break
    }
    case 'tower': g.add(box(sized ? w : 4, sized ? h : 20, sized ? d : 4, c ?? '#a9adb3')); break
    case 'wall': g.add(box(sized ? w : 4, sized ? h : 2.5, sized ? d : 0.2, c ?? '#bdb6a8')); break
    case 'car': {
      g.add(box(1.8, 0.7, 4.2, c ?? '#3d6fb6', 0, 0.3), box(1.6, 0.55, 2.2, '#9fb3c8', 0, 1, -0.2))
      for (const [x, z] of corners(0.85, 1.35)) {
        const wheel = mesh(new THREE.CylinderGeometry(0.33, 0.33, 0.25, 14), '#1e1e1e', x, 0.33, z)
        wheel.rotation.z = Math.PI / 2
        g.add(wheel)
      }
      break
    }
    case 'bicycle': {
      for (const z of [0.55, -0.55]) {
        const wheel = mesh(new THREE.TorusGeometry(0.33, 0.03, 6, 18), '#222222', 0, 0.35, z)
        wheel.rotation.y = Math.PI / 2
        g.add(wheel)
      }
      g.add(box(0.05, 0.05, 1.1, c ?? '#b03a2e', 0, 0.6))
      break
    }
    case 'boat': g.add(box(sized ? w : 2, 0.6, sized ? d : 6, c ?? '#7b5b3f'), cyl(0.05, 0.05, 4, '#5a4632', 0, 0.6)); break
    case 'horse':
      g.add(
        box(0.5, 0.7, 1.8, c ?? '#7a5230', 0, 0.9),
        box(0.3, 0.8, 0.4, c ?? '#7a5230', 0, 1.3, 0.95),
        ...corners(0.18, 0.7).map(([x, z]) => cyl(0.06, 0.05, 0.9, '#4a3420', x, 0, z)),
      )
      break
    case 'dog':
      g.add(
        box(0.25, 0.3, 0.6, c ?? '#a8834f', 0, 0.3),
        box(0.2, 0.2, 0.25, c ?? '#a8834f', 0, 0.55, 0.35),
        ...corners(0.09, 0.22).map(([x, z]) => cyl(0.03, 0.03, 0.3, '#5c4630', x, 0, z)),
      )
      break
    case 'lamp': g.add(cyl(0.06, 0.08, 4, '#3a3a3a'), ball(0.25, c ?? '#fff1c4', 0, 4.1)); break
    case 'bench':
      g.add(
        box(1.6, 0.08, 0.45, c ?? '#8a6a48', 0, 0.42),
        box(1.6, 0.4, 0.06, c ?? '#8a6a48', 0, 0.5, -0.2),
        box(0.06, 0.42, 0.4, '#3a3a3a', 0.7),
        box(0.06, 0.42, 0.4, '#3a3a3a', -0.7),
      )
      break
    case 'table': {
      const [tw, th, td] = sized ? [w, h, d] : [1.2, 0.75, 0.8]
      g.add(box(tw, 0.05, td, c ?? '#8d6b4a', 0, th - 0.05), ...corners(tw / 2 - 0.06, td / 2 - 0.06).map(([x, z]) => box(0.06, th - 0.05, 0.06, '#5a4632', x, 0, z)))
      break
    }
    case 'chair':
      g.add(
        box(0.45, 0.05, 0.45, c ?? '#7d5c3f', 0, 0.45),
        box(0.45, 0.5, 0.05, c ?? '#7d5c3f', 0, 0.5, -0.2),
        ...corners(0.19, 0.19).map(([x, z]) => box(0.04, 0.45, 0.04, '#4a3828', x, 0, z)),
      )
      break
    case 'sofa': g.add(box(2, 0.45, 0.9, c ?? '#5f6f86'), box(2, 0.5, 0.2, c ?? '#5f6f86', 0, 0.45, -0.35)); break
    case 'bed': g.add(box(1.6, 0.5, 2.1, '#d8d4cc'), box(1.6, 0.9, 0.08, c ?? '#6b5240', 0, 0, -1.05)); break
    case 'sphere': g.add(scaled(new THREE.SphereGeometry(0.5, 20, 14), [w, h, d], c)); break
    case 'cylinder': g.add(scaled(new THREE.CylinderGeometry(0.5, 0.5, 1, 20), [w, h, d], c)); break
    case 'cone': case 'pyramid': g.add(scaled(new THREE.ConeGeometry(0.5, 1, o.type === 'cone' ? 20 : 4), [w, h, d], c)); break
    case 'plane': case 'road': case 'river': case 'water': {
      const flat = box(w, Math.min(h, 0.05), d, c ?? (/river|water/.test(o.type) ? '#4f7fa8' : '#6d6d6d'))
      flat.castShadow = false
      g.add(flat)
      break
    }
    default: g.add(box(w, h, d, c))
  }
  return g
}

export function buildGround(size: [number, number], color: string) {
  const ground = box(size[0], 0.1, size[1], color, 0, -0.1)
  ground.castShadow = false
  return ground
}
