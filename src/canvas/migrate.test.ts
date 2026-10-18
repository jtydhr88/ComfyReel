import { afterEach, describe, expect, it, vi } from 'vitest'

import { project, serveReel } from '../__tests__/reelApi'
import { migrate, SCHEMA } from './migrate'
import { loadProject, saveProject } from './projects'
import { currentOutput, isEdit, type Project, type ReelNode } from './store'
import legacy from './fixtures/v0-legacy-fields.json'
import malformed from './fixtures/malformed.json'
import styles from './fixtures/v0-styles.json'

const REAL = import.meta.glob<object>('./fixtures/real-*.json', { eager: true, import: 'default' })

const copy = <T>(v: T): T => JSON.parse(JSON.stringify(v))
const byId = (p: Project, id: string) => p.nodes.find((n) => n.id === id)!
const styleOf = (n: ReelNode) => (n.data.settings as { style?: string }).style
const shown = (p: Project) => Object.fromEntries(p.nodes.map((n) => [n.id, currentOutput(n)]))

afterEach(() => vi.mocked(fetch).mockReset())

describe('migrate', () => {
  it.each(Object.entries(REAL))('opens %s unchanged apart from the schema stamp', async (_, raw) => {
    const p = await migrate(copy(raw))
    expect(p).toEqual({ ...copy(raw), schema: SCHEMA })
    expect(shown(p)).toEqual(shown(raw as Project))
  })

  it.each(Object.entries({ ...REAL, styles, legacy, malformed }))('is idempotent for %s', async (_, raw) => {
    const once = await migrate(copy(raw))
    expect(await migrate(copy(once))).toEqual(once)
  })

  it('turns style settings into linked style nodes with stable ids', async () => {
    const p = await migrate(copy(styles))
    expect(p.schema).toBe(SCHEMA)
    expect(styleOf(byId(p, 'i-a1'))).toBeUndefined()
    expect(byId(p, 'y-i-a1')).toMatchObject({ type: 'style', data: { settings: { style: 'anime' } } })
    expect(byId(p, 'y-s-a3')).toMatchObject({ type: 'style', data: { settings: { style: 'realistic' } } })
    expect(p.edges.map((e) => e.id)).toEqual(['e-i-a1-v-a2', 'e-y-i-a1-i-a1', 'e-y-s-a3-s-a3'])
    expect(byId(p, 'v-a2').data).toMatchObject({ prompt: expect.stringMatching(/^the fox runs\nStyle: cinematic film still/), settings: { duration: 5 } })
    expect(styleOf(byId(p, 'v-a2'))).toBeUndefined()
    expect(styleOf(byId(p, 'a-a4'))).toBe('anime')
    expect(styleOf(byId(p, 'i-a5'))).toBe('my:gone')
    expect(shown(p)).toMatchObject(shown(styles as Project))
    expect(currentOutput(byId(p, 'i-a1'))).toBe('/api/view?filename=fox_1.png&type=output')
  })

  it('gives two tabs migrating the same old project the same nodes', async () => {
    const [a, b] = await Promise.all([migrate(copy(styles)), migrate(copy(styles))])
    expect(a).toEqual(b)
    expect(new Set(a.nodes.map((n) => n.id)).size).toBe(a.nodes.length)
    expect(a.nodes.filter((n) => n.type === 'style')).toHaveLength(2)
  })

  it('keeps fields from earlier builds and maps the single camera', async () => {
    const p = await migrate(copy(legacy))
    expect(byId(p, 'v-b1').data.settings).toMatchObject({ camera: 'pushIn', cameras: ['pushIn'] })
    expect(byId(p, 'v-b2').data).toMatchObject({ order: ['v-b1'], outputs: ['/api/view?filename=edit_00001_.mp4&type=output'] })
    expect(isEdit(byId(p, 'v-b2'))).toBe(true)
    expect(byId(p, 'i-b3').data).toMatchObject({ key: true, order: 3 })
    expect(byId(p, 'a-b4').data).toMatchObject({ model: 'index-tts', rating: 4 })
    expect(byId(p, 't-b5').data).toMatchObject({ versions: ['Draft.', 'Once.'], text: 'Once.' })
    expect(p.viewport).toEqual({ x: -120, y: 40, zoom: 0.8 })
  })

  it('fills missing and malformed fields instead of failing', async () => {
    const p = await migrate(copy(malformed))
    expect(p.name).toBe('')
    expect(p.viewport).toEqual({ x: 0, y: 0, zoom: 1 })
    expect(p.nodes.map((n) => n.id)).toEqual(['i-c1', 'v-c2', 't-c3', 'n-3'])
    const image = byId(p, 'i-c1') as ReelNode
    expect(image.position).toEqual({ x: 10, y: 0 })
    expect(image.data).toMatchObject({ name: 'No settings', prompt: '', outputs: ['/api/view?filename=a.png&type=output'], current: 0, job: null, error: '' })
    expect(image.data.settings).toEqual({ ratio: '16:9', quality: 'standard', resolution: '2K', count: 1 })
    expect(byId(p, 'v-c2').data).toMatchObject({ job: null, current: 0, outputs: [], settings: { ratio: '16:9', resolution: '1K' } })
    expect(byId(p, 'n-3')).toMatchObject({ type: 'memo', data: { text: '42' } })
    expect(p.edges).toEqual([{ id: 'e-i-c1-v-c2', source: 'i-c1', target: 'v-c2' }])
  })

  it('stops at a newer schema without downgrading it', async () => {
    const p = await migrate({ ...copy(styles), schema: SCHEMA + 3 })
    expect(p.schema).toBe(SCHEMA + 3)
    expect(styleOf(byId(p, 'i-a1'))).toBe('anime')
  })
})

describe('loadProject', () => {
  it('migrates on every read and stamps the schema on save', async () => {
    const reel = serveReel({ projects: { old: project(copy(styles)) } })
    const tab1 = (await loadProject('old'))!
    const tab2 = (await loadProject('old'))!
    expect(tab1).toEqual(tab2)
    await saveProject('old', tab1, 0)
    expect(reel.projects.old.data).toMatchObject({ schema: SCHEMA, rev: 1 })
    const pulled = (await loadProject('old'))!
    expect(pulled.nodes.map((n) => n.id)).toEqual(tab2.nodes.map((n) => n.id))
  })

  it('returns null for a missing project', async () => {
    serveReel()
    expect(await loadProject('nope')).toBeNull()
  })
})
