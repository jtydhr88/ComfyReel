import { expect, it } from 'vitest'

import type { ObjectInfo, PromptGraph } from '../actionkit/types'
import { checkWorkflow, CUSTOM_ACTIONS, missingMarkers, type CustomAction, type Markers } from '../generation/customMarkers'
import type { LiveGraph, LiveNode } from './host'
import { isOpen, markerRows, nodeLabel, titleEdits, type MarkerRow } from './markerRows'
import { placeableIds, setTitles } from './titles'

const GRAPH: PromptGraph = {
  1: { class_type: 'CLIPTextEncode', inputs: { text: 'a cat', clip: ['4', 1] }, _meta: { title: 'Positive' } },
  2: { class_type: 'CLIPTextEncode', inputs: { text: ['9', 0], clip: ['4', 1] }, _meta: { title: 'Linked text' } },
  3: { class_type: 'EmptyLatentImage', inputs: { width: 512, height: 512, batch_size: 1 }, _meta: { title: 'Empty Latent Image' } },
  5: { class_type: 'LoadImage', inputs: { image: 'a.png' }, _meta: { title: 'Load Image' } },
  6: { class_type: 'PrimitiveInt', inputs: { value: 8 }, _meta: { title: 'Int' } },
  7: { class_type: 'SaveImage', inputs: { images: ['5', 0], from: ['1', 0], and: ['2', 0], size: ['3', 0], n: ['6', 0] }, _meta: { title: 'Save Image' } },
}
const ALL = new Set(Object.keys(GRAPH))
const TEXT = ['STRING', { multiline: true }]
const INFO: ObjectInfo = {
  CLIPTextEncode: { input: { required: { text: TEXT, clip: ['CLIP'] } }, output: ['CONDITIONING'] },
  SaveImage: { input: { required: { images: ['IMAGE'], filename_prefix: ['STRING', { default: 'ComfyUI' }] } }, output: [], output_node: true },
  PreviewImage: { input: { required: { images: ['IMAGE'] } }, output: [], output_node: true },
  VAELoader: { input: { required: { vae_name: [['a.safetensors']] } }, output: ['VAE'] },
  UNETLoader: { input: { required: { unet_name: [['a.safetensors']] } }, output: ['MODEL'] },
  CheckpointLoaderSimple: { input: { required: { ckpt_name: [['a.safetensors']] } }, output: ['MODEL', 'CLIP', 'VAE'] },
}
const LOADERS: PromptGraph = {
  ...GRAPH,
  7: { ...GRAPH[7], inputs: { ...GRAPH[7].inputs, filename_prefix: 'ComfyUI' } },
  8: { class_type: 'VAELoader', inputs: { vae_name: 'a.safetensors' } },
  9: { class_type: 'UNETLoader', inputs: { unet_name: 'a.safetensors' } },
  10: { class_type: 'CheckpointLoaderSimple', inputs: { ckpt_name: 'a.safetensors' } },
}
const IDS = new Set(Object.keys(LOADERS))

const titled = (titles: Record<string, string>, graph = GRAPH): PromptGraph =>
  Object.fromEntries(Object.entries(graph).map(([id, node]) => [id, id in titles ? { ...node, _meta: { title: titles[id] } } : node]))

const rowsOf = (graph: PromptGraph, action: CustomAction, picks: Markers = {}, placeable = ALL) => markerRows(graph, action, picks, placeable, INFO)
const find = (rows: MarkerRow[], marker: string) => rows.find((row) => row.marker === marker)!

it('each marker offers the nodes the check accepts, required ones first', () => {
  const rows = rowsOf(GRAPH, 'generate')
  expect(rows.map((row) => row.marker)).toEqual(['prompt', 'size', 'count'])
  expect(rows.filter((row) => row.required).map((row) => row.marker)).toEqual(['prompt', 'size'])
  expect(find(rows, 'prompt').options).toEqual(['1'])
  expect(find(rows, 'size').options).toEqual(['3'])
  expect(find(rows, 'count').options).toEqual(['3', '6'])
  expect(find(rowsOf(GRAPH, 'cutout'), 'image').options).toEqual(['5'])
})

it('every offered node passes the check', () => {
  for (const { id } of CUSTOM_ACTIONS) {
    for (const row of rowsOf(GRAPH, id)) {
      for (const option of row.options) {
        const name = option === '7' ? 'Out' : 'Node'
        const errors = checkWorkflow(titled({ [option]: `${name} @${row.marker}` }), id).errors.filter((e) => e !== 'customWorkflows.missingMarkers' && !e.startsWith('customWorkflows.output'))
        expect(errors, `${id} @${row.marker} on ${option}`).toEqual([])
      }
    }
  }
})

it('marked nodes are preselected whatever the case, and keep their titles', () => {
  const graph = titled({ 1: 'Positive @Prompt', 3: '@SIZE @count' })
  const rows = rowsOf(graph, 'generate')
  expect(find(rows, 'prompt').value).toBe('1')
  expect(find(rows, 'size').value).toBe('3')
  expect(find(rows, 'count').value).toBe('3')
  expect(!rows.some(isOpen)).toBe(true)
  expect(titleEdits(graph, rows)).toEqual({})
})

it('a chosen node gets the marker after its own title', () => {
  expect(titleEdits(GRAPH, rowsOf(GRAPH, 'generate', { prompt: '1', size: '3', count: '3' }))).toEqual({ 1: 'Positive @prompt', 3: 'Empty Latent Image @size @count' })
})

it('a marker moves to the chosen node and the other words stay', () => {
  const graph = titled({ 5: 'My @IMAGE, photo @image2', 8: 'Other' }, { ...GRAPH, 8: GRAPH[5] })
  const rows = rowsOf(graph, 'edit', { image: '8', prompt: '', save: '' }, new Set([...ALL, '8']))
  expect(titleEdits(graph, rows)).toEqual({ 5: 'My, photo @image2', 8: 'Other @image' })
})

it('an optional marker set to not used is taken off', () => {
  const graph = titled({ 1: '@prompt', 3: '@size', 6: '@count' })
  expect(titleEdits(graph, rowsOf(graph, 'generate', { count: '' }))).toEqual({ 6: '' })
})

it('@width and @height cover @size', () => {
  const sides = { 6: { ...GRAPH[6], _meta: { title: '@width' } }, 8: { ...GRAPH[6], _meta: { title: '@height' } } }
  const graph = { ...titled({ 1: '@prompt' }), ...sides, 7: { ...GRAPH[7], inputs: { ...GRAPH[7].inputs, h: ['8', 0] } } } as PromptGraph
  const rows = rowsOf(graph, 'generate', {}, new Set([...ALL, '8']))
  expect(checkWorkflow(graph, 'generate').errors).toEqual([])
  expect(find(rows, 'size').covered).toBe('@width + @height')
  expect(!rows.some(isOpen)).toBe(true)
  expect(titleEdits(graph, rows)).toEqual({})
})

it('a workflow without a size node offers @width and @height', () => {
  const { 3: _, ...graph } = GRAPH
  const rows = rowsOf(graph, 'generate', { width: '6' })
  expect(rows.filter((row) => row.required).map((row) => row.marker)).toEqual(['prompt', 'size', 'width', 'height'])
  expect(isOpen(find(rows, 'height'))).toBe(true)
  expect(!rowsOf(graph, 'generate', { width: '6', height: '6', prompt: '1' }).some(isOpen)).toBe(true)
})

it('@save is required when the workflow has several ends', () => {
  const graph = { ...GRAPH, 8: { class_type: 'PreviewImage', inputs: { images: ['5', 0] } } } as PromptGraph
  const save = find(rowsOf(graph, 'upscale', {}, new Set([...ALL, '8'])), 'save')
  expect(save.required).toBe(true)
  expect(save.options).toEqual(['7', '8'])
  expect(missingMarkers(titled({ 5: '@image' }, graph), 'upscale')).toEqual(['save'])
})

it('@prompt offers the multiline text nodes, or any text node when there are none', () => {
  expect(find(rowsOf(LOADERS, 'generate', {}, IDS), 'prompt').options).toEqual(['1'])
  const { 1: _, ...rest } = LOADERS
  expect(find(rowsOf(rest, 'generate', {}, IDS), 'prompt').options).toEqual(['5', '7', '8', '9', '10'])
})

it('@unet offers the nodes whose first output is the model', () => {
  expect(find(rowsOf(LOADERS, 'generate', {}, IDS), 'unet').options).toEqual(['9', '10'])
})

it('@save offers output nodes only, and shows when required or carried', () => {
  expect(find(rowsOf(LOADERS, 'generate', {}, IDS), 'save').options).toEqual(['7'])
  expect(rowsOf(GRAPH, 'generate').some((row) => row.marker === 'save')).toEqual(false)
  const carried = titled({ 7: '@save' })
  expect(find(rowsOf(carried, 'generate'), 'save').value).toEqual('7')
  expect(find(rowsOf(carried, 'generate', { save: '' }), 'save').value).toEqual('')
})

it('a node that carries the marker stays offered and chosen outside the narrowed list', () => {
  const rows = rowsOf(titled({ 7: '@prompt', 8: '@unet' }, LOADERS), 'generate', {}, IDS)
  expect(find(rows, 'prompt').options).toEqual(['1', '7'])
  expect(find(rows, 'prompt').value).toEqual('7')
  expect(find(rows, 'unet').value).toEqual('8')
})

it('a required marker with one node is chosen until the user clears it, an optional one is not', () => {
  const rows = rowsOf(GRAPH, 'generate')
  expect([find(rows, 'prompt').value, find(rows, 'size').value, find(rows, 'count').value]).toEqual(['1', '3', ''])
  expect(find(rowsOf(GRAPH, 'generate', { size: '' }), 'size').value).toEqual('')
  expect(find(rowsOf(titled({ 2: '@prompt' }), 'generate'), 'prompt').value).toEqual('1')
  expect(find(rowsOf({ ...GRAPH, 8: GRAPH[1] }, 'generate', {}, IDS), 'prompt').value).toEqual('')
})

it('an optional marker without a node is hidden, a required one stays', () => {
  const { 5: _, 6: __, ...graph } = GRAPH
  expect(rowsOf(graph, 'generate').map((row) => row.marker)).toEqual(['prompt', 'size', 'count'])
  expect(find(rowsOf(graph, 'upscale'), 'image').options).toEqual([])
})

it('text nodes show the start of their text', () => {
  const graph: PromptGraph = {
    1: { ...GRAPH[1], inputs: { text: ' a cat\n on a sofa by the window at night' } },
    2: { ...GRAPH[1], inputs: { text: '' } },
    3: GRAPH[3],
  }
  expect(nodeLabel(graph, 'prompt', '1')).toEqual('Positive #1: a cat on a sofa by the w…')
  expect(nodeLabel(GRAPH, 'prompt', '1')).toEqual('Positive #1: a cat')
  expect(nodeLabel(graph, 'prompt', '2')).toEqual('Positive #2')
  expect(nodeLabel(graph, 'size', '3')).toEqual('Empty Latent Image #3')
})

it('@width and @height are listed once without a size node', () => {
  const { 3: _, ...graph } = GRAPH
  const marks = rowsOf(graph, 'applyEdit').map((row) => row.marker)
  expect(marks.filter((marker) => marker === 'width' || marker === 'height')).toEqual(['width', 'height'])
  expect(rowsOf(GRAPH, 'applyEdit').map((row) => row.marker)).not.toContain('width')
})

it('titles reach nodes inside subgraphs, and a node shared by two of them is left out', () => {
  const node = (title: string, subgraph?: LiveGraph): LiveNode => Object.assign(Object.create({ constructor: { title: 'Load Image' } }), { title, type: 'LoadImage', subgraph })
  const graphOf = (nodes: Record<string, LiveNode>): LiveGraph => ({ getNodeById: (id) => nodes[id] ?? null })
  const own = node('Own')
  const plain = node('@image')
  const twice = graphOf({ 1: node('Shared') })
  const root = graphOf({ 1: plain, 2: node('Sub', graphOf({ 4: node('Deep', graphOf({ 5: own })) })), 3: node('A', twice), 6: node('B', twice) })
  expect([...placeableIds(root, ['1', '2:4:5', '3:1', '6:1', '9', '1:7'])]).toEqual(['1', '2:4:5'])
  setTitles(root, { '2:4:5': 'Own @image', 1: '' })
  expect(own.title).toBe('Own @image')
  expect(plain.title).toBe('Load Image')
})
