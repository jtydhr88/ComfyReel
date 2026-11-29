function pad(buf, fill) {
  const extra = (4 - (buf.length % 4)) % 4
  return extra ? Buffer.concat([buf, Buffer.alloc(extra, fill)]) : buf
}

function floats(values) {
  const buf = Buffer.alloc(values.length * 4)
  values.forEach((v, i) => buf.writeFloatLE(v, i * 4))
  return buf
}

const IDENTITY = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]

export function glb({ skinned = false, animated = false } = {}) {
  const positions = [-0.3, 0, 0, 0.3, 0, 0, 0, 1.7, 0]
  const parts = [floats(positions)]
  const views = [{ buffer: 0, byteOffset: 0, byteLength: 36 }]
  const accessors = [{ bufferView: 0, componentType: 5126, count: 3, type: 'VEC3', min: [-0.3, 0, 0], max: [0.3, 1.7, 0] }]
  const attributes = { POSITION: 0 }
  const nodes = [{ name: 'mesh', mesh: 0 }]
  const json = { asset: { version: '2.0', generator: 'comfyreel fake-comfy' }, scene: 0, scenes: [{ nodes: [0] }], nodes, meshes: [{ primitives: [{ attributes }] }], accessors, bufferViews: views }
  let offset = 36
  const push = (buf, accessor) => {
    parts.push(buf)
    views.push({ buffer: 0, byteOffset: offset, byteLength: buf.length })
    offset += buf.length
    accessors.push({ bufferView: views.length - 1, ...accessor })
    return accessors.length - 1
  }
  if (skinned) {
    attributes.JOINTS_0 = push(Buffer.from([0, 1, 0, 0, 0, 1, 0, 0, 1, 0, 0, 0]), { componentType: 5121, count: 3, type: 'VEC4' })
    attributes.WEIGHTS_0 = push(floats([0.5, 0.5, 0, 0, 0.5, 0.5, 0, 0, 1, 0, 0, 0]), { componentType: 5126, count: 3, type: 'VEC4' })
    const ibm = push(floats([...IDENTITY, ...IDENTITY]), { componentType: 5126, count: 2, type: 'MAT4' })
    nodes.push({ name: 'root', children: [2], translation: [0, 0, 0] }, { name: 'spine', translation: [0, 1, 0] })
    json.scenes[0].nodes.push(1)
    nodes[0].skin = 0
    json.skins = [{ joints: [1, 2], inverseBindMatrices: ibm }]
    if (animated) {
      const times = push(floats([0, 0.5, 1]), { componentType: 5126, count: 3, type: 'SCALAR', min: [0], max: [1] })
      const rots = push(floats([0, 0, 0, 1, 0, 0, 0.3826834, 0.9238795, 0, 0, 0, 1]), { componentType: 5126, count: 3, type: 'VEC4' })
      json.animations = [{ name: 'fake', samplers: [{ input: times, output: rots, interpolation: 'LINEAR' }], channels: [{ sampler: 0, target: { node: 2, path: 'rotation' } }] }]
    }
  }
  const bin = pad(Buffer.concat(parts), 0)
  json.buffers = [{ byteLength: bin.length }]
  const text = pad(Buffer.from(JSON.stringify(json)), 0x20)
  const header = Buffer.alloc(12)
  header.writeUInt32LE(0x46546c67, 0)
  header.writeUInt32LE(2, 4)
  header.writeUInt32LE(12 + 8 + text.length + 8 + bin.length, 8)
  const chunk = (data, type) => {
    const head = Buffer.alloc(8)
    head.writeUInt32LE(data.length, 0)
    head.writeUInt32LE(type, 4)
    return Buffer.concat([head, data])
  }
  return Buffer.concat([header, chunk(text, 0x4e4f534a), chunk(bin, 0x004e4942)])
}
