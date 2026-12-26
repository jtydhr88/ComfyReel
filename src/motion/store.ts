import { create } from 'zustand'

import { hasFilmNodes } from '../actionkit/preview'
import { api } from '../platform/comfy/api'

export const useMotion = create<{ installed: boolean }>(() => ({ installed: false }))

export async function loadMotion() {
  useMotion.setState({ installed: await hasFilmNodes(api) })
}
