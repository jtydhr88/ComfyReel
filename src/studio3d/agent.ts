import { t } from '../platform/i18n'
import { clearSightlines } from './build'
import { assetPath, saveStudio, writeAsset } from './projects'
import { keepApart, shotAt } from './spec'
import { writeSpec } from './specRules'
import type { StudioStage } from './stage'
import { useStudio } from './state'

const COVER_MS = 60_000
let lastCover = 0

export async function runPrompt(stage: StudioStage, text: string, images: string[] = []) {
  const { spec, settings, messages, meta, set, edit } = useStudio.getState()
  set({ generating: true, messages: [...messages, { role: 'user', text, images }], save: 'dirty' })
  if (meta && !messages.length && meta.name === t('studio3d.untitled')) set({ meta: { ...meta, name: text.slice(0, 30) } })
  try {
    const next = await writeSpec({ prompt: text, previous: spec?.objects.length ? spec : null, aspect: settings.aspect, duration: settings.duration, images })
    keepApart(next)
    const built = await stage.load(next)
    if (built) clearSightlines(built, next)
    edit(next)
    set({
      ready: useStudio.getState().ready || !!built,
      messages: [
        ...useStudio.getState().messages,
        { role: 'assistant', text: t('studio3d.built', next.title, next.objects.length, next.cameras.length, next.shots.length, next.duration) },
      ],
    })
  } catch (e) {
    set({ messages: [...useStudio.getState().messages, { role: 'error', text: t('studio3d.failed', e instanceof Error ? e.message : String(e)) }] })
  } finally {
    set({ generating: false })
  }
}

export async function persist(stage: StudioStage | null) {
  const { meta, settings, spec, messages, set } = useStudio.getState()
  if (!meta) return
  set({ save: 'saving' })
  let cover = meta.cover
  if (stage?.built && spec && Date.now() - lastCover > COVER_MS) {
    lastCover = Date.now()
    cover = `${await writeAsset(assetPath(meta.id, 'cover.jpg'), await stage.renderImage(shotAt(spec, stage.time), 480, 270))}?v=${lastCover}`
  }
  const saved = await saveStudio({ meta: { ...meta, cover }, config: { version: 1, settings, spec, messages } })
  const now = useStudio.getState()
  set({
    meta: { ...now.meta!, cover: saved.cover, updated: saved.updated },
    save: now.spec === spec && now.messages === messages && now.settings === settings && now.save === 'saving' ? 'saved' : 'dirty',
  })
}
