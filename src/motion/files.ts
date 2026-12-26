import { isMotion, nodeById, useReel } from '../canvas/store'
import { uploadFile } from '../platform/comfy/api'
import { useMotion } from './store'

export type FilmFileKind = 'model' | 'lottie'

export interface FilmFile { src: string; name: string; kind: FilmFileKind }

const FILM_FILES = ',.glb,.json'

export const withFilmFiles = (accept: string) => (useMotion.getState().installed ? accept + FILM_FILES : accept)

async function isLottie(file: File): Promise<boolean> {
  try {
    const { fr, layers } = JSON.parse(await file.text())
    return typeof fr === 'number' && Array.isArray(layers)
  } catch { return false }
}

export async function filmFileKind(file: File): Promise<FilmFileKind | null> {
  if (!useMotion.getState().installed) return null
  if (/\.glb$/i.test(file.name)) return 'model'
  return /\.json$/i.test(file.name) && await isLottie(file) ? 'lottie' : null
}

export async function holdFiles(files: { file: File; kind: FilmFileKind }[], target: string | undefined, add: () => string) {
  const held = await Promise.all(files.map(async ({ file, kind }) => ({ src: await uploadFile(file, file.name), name: file.name, kind })))
  const node = target ? nodeById(target) : undefined
  const id = isMotion(node) ? node.id : add()
  const { nodes, patch } = useReel.getState()
  const before = nodes.filter(isMotion).find((n) => n.id === id)?.data.files ?? []
  patch(id, { files: [...before.filter((f) => !held.some((h) => h.src === f.src)), ...held] })
}
