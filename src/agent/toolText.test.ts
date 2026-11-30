import { beforeEach, describe, expect, it } from 'vitest'

import { BLEND, SCALE } from '../actions/fixtures/defs'
import { useActions } from '../actions/store'
import type { BotBlock } from './bot'
import { actionLabel, approvalDetail, toolArg, toolSubject } from './toolText'

const use = (name: string, input: Record<string, unknown>): BotBlock => ({ type: 'tool_use', name: `mcp__comfyreel__${name}`, id: 't', input })
const shown = (b: BotBlock) => [toolSubject(b), toolArg(b)]

beforeEach(() => useActions.setState({ list: [SCALE, BLEND] }))

describe('tool rows of custom actions', () => {
  it('name the action of run_action whether the agent passed its id, its reference or its name', () => {
    expect(shown(use('run_action', { action: 'scale1', inputs: ['i-1'] }))).toEqual(['Half size', 'Half size'])
    expect(shown(use('run_action', { action: 'action:blend1' }))).toEqual(['Blend', 'Blend'])
    expect(shown(use('run_action', { action: 'blend' }))).toEqual(['Blend', 'Blend'])
  })

  it('name the action of apply_tool and of a custom node, never its id', () => {
    expect(shown(use('apply_tool', { id: 'i-1', tool: 'action:scale1', params: { Scale: 2 } }))).toEqual(['Half size', 'Half size'])
    expect(shown(use('apply_tool', { id: 'i-1', tool: 'upscale' }))).toEqual(['upscale', 'upscale'])
    expect(toolArg(use('add_node', { kind: 'custom', action: 'blend1' }))).toBe('Blend')
    expect(toolArg(use('add_node', { kind: 'custom', action: 'blend1', name: 'Mix' }))).toBe('Mix')
    expect(toolArg(use('update_node', { id: 'c-1', action: 'scale1' }))).toBe('Half size')
    expect(toolArg(use('custom_action', { op: 'delete', action: 'scale1' }))).toBe('Half size')
    expect(toolArg(use('custom_action', { op: 'save', name: 'Shrink', workflow: {} }))).toBe('Shrink')
    expect(toolArg(use('custom_workflow', { action: 'list' }))).toBe('list')
  })

  it('fall back to a neutral label once the action is deleted', () => {
    useActions.setState({ list: [] })
    expect(actionLabel('scale1')).toBe('actions.anonymous')
    expect(shown(use('run_action', { action: 'scale1' }))).toEqual(['actions.anonymous', 'actions.anonymous'])
    expect(shown(use('apply_tool', { tool: 'action:scale1' }))).toEqual(['actions.anonymous', 'actions.anonymous'])
  })

  it('show the action name in the run approval detail', () => {
    expect(approvalDetail('action:scale1')).toBe('Half size')
    expect(approvalDetail('scale1')).toBe('Half size')
    expect(approvalDetail('a sunny street')).toBe('a sunny street')
  })
})
