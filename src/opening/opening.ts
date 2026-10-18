import { imageDims } from '../platform/media'
import type { Built } from '../generation/ops'
import { videoSize } from '../generation/size'
import { editGraph, i2vGraph } from '../generation/workflows'

export const OPENING_SECONDS = 5

export interface PresetLook { content: string; refs: string[] }

export const DESIGN_LOOKS: Record<string, string> = {
  minimal: 'minimal premium sans-serif lettering with generous letter spacing',
  calligraphy: 'Chinese brush calligraphy with visible ink texture',
  handwritten: 'artistic handwritten lettering',
  anime: 'bold dynamic anime logo lettering with speed lines',
  cyber: 'neon cyberpunk lettering with glowing outlines',
  gothic: 'ornate gothic dark fantasy blackletter',
}

export const MOTION_LOOKS: Record<string, string> = {
  blur: 'The title fades in from a soft blur into crisp focus',
  particles: 'Glowing particles swirl in and gather to form the title, then drift gently around it',
  glitch: 'The title flickers in with digital glitch distortion, RGB split and scanlines, then stabilizes',
  stroke: 'The title is drawn stroke by stroke as if written with a glowing brush',
  assemble: 'Pieces of the title letters fly in from different directions and snap together',
  impact: 'The title slams into frame with a shockwave, a burst of dust and a slight camera shake',
}

const SMART_MOTION = 'Light sweeps across the title letters and a soft glow blooms, then the title settles'

export async function titleCardGraph(frame: string, title: string, look: PresetLook | null): Promise<Built> {
  const style = look?.content ? ` in this style: ${look.content}` : ', with typography that matches the mood of the image'
  const refs = look?.refs.length ? ' Match the lettering style of the other reference images.' : ''
  const letters = Array.from(new Intl.Segmenter().segment(title), (g) => g.segment).join(' ')
  const prompt = `Turn this film frame into a cinematic movie title card. Add the title text "${title}" (exactly these characters: ${letters}) ` +
    `as large, clearly legible title typography${style}, placed well in the composition with good contrast and a subtle glow or shadow. ` +
    `Do not add any other text.${refs}`
  return editGraph(frame, prompt, look?.refs)
}

export async function titleMotionGraph(card: string, look: PresetLook | null, first?: string): Promise<Built> {
  const [w, h] = await imageDims(card)
  const blend = first ? ' The shot starts on the live footage and transitions smoothly into the title card.' : ''
  const prompt = `Cinematic movie title sequence. ${look?.content || SMART_MOTION}, with a slow camera push in. ` +
    `The title stays sharp and legible and the background moves gently.${blend} Sound: a cinematic title hit with a soft riser.`
  return i2vGraph(first ?? card, first ? card : null, prompt, videoSize(w / h), OPENING_SECONDS)
}
