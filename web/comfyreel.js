import { app } from '../../scripts/app.js'

app.registerExtension({
  name: 'ComfyReel.TopBar',
  actionBarButtons: [{ icon: 'icon-[lucide--clapperboard]', label: 'ComfyReel', tooltip: 'Open ComfyReel', onClick: () => location.assign('/comfyreel/') }],
})
