import { app } from '../../scripts/app.js'

app.registerExtension({
  name: 'ComfyReel.TopBar',
  get actionBarButtons() {
    const locale = app.extensionManager?.setting?.get('Comfy.Locale') || navigator.language
    const tooltip = locale.startsWith('zh') ? '打开 ComfyReel' : 'Open ComfyReel'
    return [{ icon: 'icon-[lucide--clapperboard]', label: 'ComfyReel', tooltip, onClick: () => location.assign('/comfyreel/') }]
  },
})
