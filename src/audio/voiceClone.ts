import { annotated, type PromptGraph } from '../platform/comfy/api'
import { queuePrompt, waitForFiles } from '../platform/comfy/queue'
import { speechGraph } from '../generation/generate'
import { cloneModel } from '../generation/models'
import { defaultSettings } from '../generation/settings'
import { denoiseNodes } from './speech'

function denoise(graph: PromptGraph, audio: [string, number]) {
  Object.assign(graph, denoiseNodes(audio))
  graph.dn2 = { class_type: 'SaveAudio', inputs: { audio: ['dn1', 0], filename_prefix: 'comfyreel/voice-sample' } }
}

export async function cleanSample(src: string): Promise<string> {
  const graph: PromptGraph = { dn0: { class_type: 'LoadAudio', inputs: { audio: annotated(src) } } }
  denoise(graph, ['dn0', 0])
  return (await waitForFiles(await queuePrompt(graph), 'dn2'))[0]
}

export async function cloneSample(src: string, clean: boolean, line: string): Promise<{ audio: string; demo: string }> {
  const { graph, result } = await speechGraph(cloneModel(), line, defaultSettings('audio'), src)
  if (clean) {
    const load = Object.keys(graph).find((k) => graph[k].class_type === 'LoadAudio')!
    denoise(graph, [load, 0])
    for (const n of Object.values(graph)) if (Array.isArray(n.inputs.reference_audio) && n.inputs.reference_audio[0] === load) n.inputs.reference_audio = ['dn1', 0]
  }
  const id = await queuePrompt(graph)
  const [demo] = await waitForFiles(id, result)
  return { audio: clean ? (await waitForFiles(id, 'dn2'))[0] : src, demo }
}
