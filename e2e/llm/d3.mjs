const SCENE = {
  characters: [
    { bodyType: 'female', position: { x: -1, y: 0, z: 0 }, rotation: { x: 0, y: 20, z: 0 }, scale: { x: 1, y: 1, z: 1 }, jointAngles: { head: { nod: 5 } }, imageBBox: [0.1, 0.2, 0.35, 0.95] },
    { bodyType: 'mannequin', position: { x: 1, y: 0, z: 0.5 }, rotation: { x: 0, y: -20, z: 0 }, imageBBox: { x1: 0.6, y1: 0.2, x2: 0.85, y2: 0.95 } },
  ],
  props: [{ assetId: 'round_table', position: { x: 0, y: 0, z: 0 } }, { assetId: 'not_a_prop', position: { x: 3, y: 0, z: 0 } }],
  cameras: [{ position: { x: 0, y: 1.6, z: 6 }, lookAt: { x: 0, y: 1.2, z: 0 }, fov: 40 }],
  characterGroups: [{ label: '对话组', members: [0, 1] }],
}

const MOVE = { interpolation: 'linear', keyframes: [{ t: 0, position: [0, 2, 8], look_at: [0, 1.2, 0], fov: 50 }, { t: 1.5, position: [0, 1.8, 5], look_at: [0, 1.2, 0], fov: 40 }, { t: 3, position: [2, 0.1, 4], look_at: [0, 1, 0], fov: 95 }] }

export default [
  { name: 'd3 scene import', match: '还原成 3D 导演台里的站位场景', reply: `场景如下：\n\`\`\`json\n${JSON.stringify(SCENE)}\n\`\`\`` },
  { name: 'd3 ai camera', match: '运镜描述：D3AI', reply: JSON.stringify(MOVE) },
  { name: 'd3 ai camera bad', match: '运镜描述：D3BAD', reply: '{"keyframes": []}' },
  { name: 'd3 composer tool', match: 'D3COMPOSER', afterTool: false, tools: [{ name: 'director_apply', arguments: { commands: [{ op: 'add_character', ref: 'hero', body: 'teen', at: { x: 0, z: 0.5 }, pose: 'wave' }, { op: 'add_camera', ref: 'cam', shot_size: 'full', look_at: 'hero' }] } }] },
  { name: 'd3 composer done', match: 'D3COMPOSER', scope: 'user', afterTool: true, reply: 'D3 已搭好场景' },
]
