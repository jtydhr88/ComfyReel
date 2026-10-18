import { t } from '../platform/i18n'
import { shortId } from '../platform/id'
import { modelOf } from '../generation/models'
import { openProject } from '../canvas/projects'
import { studioHref } from '../studio3d/projects'
import { IconCharacter } from '../ui/assetIcons'
import { IconCube, IconImage, IconScissors, IconScript, IconSpark, IconVideo } from '../ui/icons'
import '../styles/home.css'

export const newProject = (start?: string) => openProject(shortId() + shortId(), start)

const MODEL_TILES: [string, typeof IconImage][] = [['minimax-h3', IconVideo], ['qwen-image-2.1', IconImage], ['z-image-turbo', IconImage]]

export function ModelTiles() {
  return (
    <>
      {MODEL_TILES.map(([id, Icon]) => {
        const model = modelOf(id)!
        return <button key={id} title={model.desc} onClick={() => newProject(`${model.kind}:${id}`)}><span><Icon size={26} /></span>{model.label}</button>
      })}
    </>
  )
}

const FEATURES: [string, typeof IconImage][] = [['script', IconScript], ['director', IconSpark], ['characters', IconCharacter], ['edit', IconScissors], ['studio', IconCube]]

export function Features() {
  return (
    <>
      <div className="cr-home-head-row"><h2>{t('home.features')}</h2></div>
      <div className="cr-home-features">
        {FEATURES.map(([key, Icon]) => (
          <button key={key} onClick={() => (key === 'studio' ? location.assign(studioHref(null)) : newProject(key))}>
            <span className={`cr-home-feature-cover is-${key}`}><Icon size={44} /></span>
            <span className="cr-home-feature-name">{t(`home.feature.${key}`)}</span>
          </button>
        ))}
      </div>
    </>
  )
}
