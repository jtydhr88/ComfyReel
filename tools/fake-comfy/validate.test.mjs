import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'

import { loadInfo } from './server.mjs'
import { validatePrompt } from './validate.mjs'

const info = loadInfo()
const workflow = (name) => JSON.parse(readFileSync(join(import.meta.dirname, '..', '..', 'workflows', name), 'utf8'))
const check = (graph, hasFile = () => true) => validatePrompt(graph, { info, hasFile })

test('the shipped text to image workflow passes', () => {
  assert.equal(check(workflow('qwen-image-2.1-t2i.api.json')), null)
})

test('unknown classes, bad combos, out of range numbers and missing files are rejected', () => {
  assert.equal(check({ 1: { class_type: 'NoSuchNode', inputs: {} } }).error.type, 'missing_node_type')
  const graph = workflow('qwen-image-2.1-t2i.api.json')
  graph['1'].inputs.unet_name = 'missing.safetensors'
  graph['5'].inputs.width = 0
  const res = check(graph)
  assert.equal(res.error.type, 'prompt_outputs_failed_validation')
  assert.equal(res.node_errors['1'].errors[0].type, 'value_not_in_list')
  assert.equal(res.node_errors['5'].errors[0].type, 'value_smaller_than_min')
  const upscale = workflow('upscale-ultrasharp-4x.api.json')
  assert.equal(Object.values(check(upscale, () => false).node_errors)[0].errors[0].message, 'Invalid file')
})

test('links must point at an existing output of a matching type', () => {
  const graph = workflow('qwen-image-2.1-t2i.api.json')
  graph['8'].inputs.vae = ['1', 0]
  assert.equal(check(graph).node_errors['8'].errors[0].type, 'return_type_mismatch')
  graph['8'].inputs.vae = ['99', 0]
  assert.equal(check(graph).node_errors['8'].errors[0].type, 'bad_linked_input')
})
