import { useReactFlow, type XYPosition } from '@xyflow/react'

import { attach } from '../../agent/modes'
import { useBot } from '../../agent/bot'
import { download, saveBlob } from '../../platform/download'
import { t } from '../../platform/i18n'
import { ASSET_FOLDER_MIME, ASSET_MIME } from '../../canvas/refDrag'
import { removeAssetFolders, useAssetLibrary, type AssetFolder } from '../assetLibrary'
import { assetMedia, assetText, removeAssets, useAssets, type MediaAsset } from '../assets'
import { assetsUnder } from '../assetTree'
import { placeAssets } from '../placeAssets'
import { ask } from '../../ui/ask'
import { toast } from '../../ui/Toast'

const STAGGER_MS = 300

export function droppedAssets(data: DataTransfer): { assets: MediaAsset[]; folder?: AssetFolder } {
  const { assets } = useAssets.getState()
  const { folders } = useAssetLibrary.getState()
  const asset = assets.find((a) => a.id === data.getData(ASSET_MIME))
  if (asset) return { assets: [asset] }
  const folder = folders.find((f) => f.id === data.getData(ASSET_FOLDER_MIME))
  return folder ? { assets: assetsUnder(folder.id, assets, folders), folder } : { assets: [] }
}

export function toAgent(assets: MediaAsset[]) {
  const media = assets.flatMap((a) => assetMedia(a).map((m) => ({ id: '', name: a.name, kind: m.kind, src: m.src })))
  if (!media.length) return toast(t('massets.noAgentContent'), true)
  media.forEach(attach)
  useBot.setState({ open: true })
}

export function downloadAssets(assets: MediaAsset[]) {
  const files = assets.flatMap((a) => assetMedia(a).map((m) => () => download(m.src)))
  const texts = assets.filter((a) => assetText(a)).map((a) => () => saveBlob(new Blob([assetText(a)], { type: 'text/plain' }), `${a.name}.txt`))
  const all = [...files, ...texts]
  if (!all.length) return toast(t('massets.noDownload'), true)
  all.forEach((run, i) => setTimeout(run, i * STAGGER_MS))
}

export async function deleteAsset(a: MediaAsset, title = t('massets.deleteTitle')) {
  if (!(await ask({ title, message: t('massets.deleteAsk', a.name || t('massets.unnamed')), confirm: t('massets.delete'), danger: true }))) return false
  await removeAssets([a.id])
  toast(t('massets.deleted'))
  return true
}

export async function deleteFolder(f: AssetFolder) {
  if (!(await ask({ title: t('massets.deleteFolder'), message: t('massets.deleteAsk', f.name || t('massets.unnamed')), confirm: t('massets.delete'), danger: true }))) return false
  await removeAssetFolders([f.id])
  toast(t('massets.deleted'))
  return true
}

export function useToCanvas() {
  const rf = useReactFlow()
  return (assets: MediaAsset[], how: { at?: XYPosition; group?: string } = {}) => {
    const placed = placeAssets(assets, { ...how, centre: rf.screenToFlowPosition({ x: innerWidth / 2, y: innerHeight / 2 }) })
    if (!placed.length) return toast(t('massets.noCanvasContent'), true)
    toast(t('massets.sentToCanvas'))
  }
}
