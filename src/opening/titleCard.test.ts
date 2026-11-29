import { describe, expect, it } from 'vitest'

import { media } from '../__tests__/graph'
import { useToolPrompts } from '../generation/toolPrompts'
import { titleCardGraph, TITLE_ONLY } from './opening'

const promptOf = (graph: Record<string, { inputs: Record<string, unknown> }>) => Object.values(graph).map((n) => n.inputs.prompt).find((p) => typeof p === 'string') as string

describe('title card prompt', () => {
  it('asks for the title and nothing else written, in the editable rule', async () => {
    const built = await titleCardGraph(media('frame.png'), '雨夜', null)
    expect(promptOf(built.graph as never)).toContain(TITLE_ONLY)
    expect(TITLE_ONLY).toMatch(/seal.*signature.*logo/)
    useToolPrompts.setState({ texts: { titleCard: 'Only the title.' } })
    expect(promptOf((await titleCardGraph(media('frame.png'), '雨夜', null)).graph as never)).toContain('Only the title.')
    useToolPrompts.setState({ texts: {} })
  })
})
