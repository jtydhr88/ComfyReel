import { api } from 'comfyui/api'
import { app } from 'comfyui/app'
import { createRoot, type Root } from 'react-dom/client'

import { lang, t } from '../platform/i18n'
import css from './editor.css?inline'
import { createLinks, staleCount } from './links'
import { LinkTab } from './LinkTab'
import { setEditorLocale } from './locale'

const TAB = 'comfyreel'
const ICON = 'icon-[lucide--clapperboard]'

const links = createLinks(app, api)
let mounted: { el: HTMLElement; root: Root } | null = null

const readLocale = () => setEditorLocale(app.extensionManager?.setting.get('Comfy.Locale') || navigator.language)

function draw() {
  readLocale()
  mounted?.root.render(<LinkTab key={lang} links={links} />)
}

function unmount() {
  mounted?.root.unmount()
  mounted = null
}

app.registerExtension({
  name: 'ComfyReel.TopBar',
  get actionBarButtons() {
    readLocale()
    return [{ icon: ICON, label: 'ComfyReel', tooltip: t('links.open'), onClick: () => location.assign('/comfyreel/') }]
  },
  setup() {
    const { workflow, registerSidebarTab, getSidebarTabs } = app.extensionManager!
    const style = document.createElement('style')
    style.textContent = css
    document.head.append(style)
    registerSidebarTab({
      id: TAB,
      title: 'ComfyReel',
      label: 'Reel',
      icon: ICON,
      tooltip: 'ComfyReel',
      type: 'custom',
      render(el) {
        if (mounted?.el === el) return
        unmount()
        el.classList.add('cre-root')
        mounted = { el, root: createRoot(el) }
        draw()
      },
      destroy: unmount,
    })
    links.use.subscribe((state) => {
      const count = staleCount(state)
      getSidebarTabs().find((tab) => tab.id === TAB)!.iconBadge = count ? String(count) : undefined
    })
    app.ui.settings.addEventListener('Comfy.Locale.change', draw)
    links.watch(workflow)
    links.load().catch((e: unknown) => console.error('ComfyReel:', e))
  },
})
