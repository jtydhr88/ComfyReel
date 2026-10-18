import { t } from '../platform/i18n'
import { hash, RESOURCES, safeName, secToFrames, tracksOf, uniqueSources, type Item, type Project } from './nle'
import type { ZipEntry } from './zip'

const PREMIERE_SCRIPT = 'prepare-premiere-xml.command'

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;')
const comment = (s: string) => s.replace(/--/g, '- -')
const shq = (s: string) => `'${s.replace(/'/g, `'\\''`)}'`
const num = (v: number) => String(Number(v.toFixed(6)))

const rate = (fps: number, pad: string) => [`${pad}<rate>`, `${pad}  <timebase>${fps}</timebase>`, `${pad}  <ntsc>FALSE</ntsc>`, `${pad}</rate>`]

const videoFormat = (w: number, h: number, fps: number, pad: string) => [
  `${pad}<samplecharacteristics>`, ...rate(fps, `${pad}  `), `${pad}  <width>${Math.max(1, Math.round(w))}</width>`, `${pad}  <height>${Math.max(1, Math.round(h))}</height>`,
  `${pad}  <anamorphic>FALSE</anamorphic>`, `${pad}  <pixelaspectratio>square</pixelaspectratio>`, `${pad}  <fielddominance>none</fielddominance>`, `${pad}</samplecharacteristics>`,
]

const audioFormat = (pad: string) => [`${pad}<samplecharacteristics>`, `${pad}  <depth>16</depth>`, `${pad}  <samplerate>48000</samplerate>`, `${pad}</samplecharacteristics>`]

const parameter = (id: string, value: string, pad: string) => [
  `${pad}<parameter>`,
  `${pad}  <parameterid>${id}</parameterid>`,
  `${pad}  <name>${id}</name>`,
  `${pad}  <value>${value}</value>`,
  `${pad}</parameter>`,
]

function effect(name: string, id: string, category: string, media: string, params: string[]) {
  return ['        <filter>', '          <effect>', `            <name>${name}</name>`, `            <effectid>${id}</effectid>`, `            <effectcategory>${category}</effectcategory>`,
    `            <effecttype>${category}</effecttype>`, `            <mediatype>${media}</mediatype>`, ...params, '          </effect>', '        </filter>']
}

const level = (item: Item, p: Project) => {
  const volume = Math.max(0, Math.min(1, p.audioVolume))
  return Math.max(-60, Math.min(20, item.decibel + (volume <= 0 ? -60 : 20 * Math.log10(volume))))
}

interface MediaFile { id: string; name: string; url: string }

const fileOf = (item: Item, index: number, path: string): MediaFile => ({
  id: `${item.type}-file-${index + 1}-${hash(item.src)}`, name: path.split('/').pop()!, url: `file://localhost/${path.split('/').map(encodeURIComponent).join('/')}`,
})

function clipitem(item: Item, p: Project, index: number, file: MediaFile) {
  const start = secToFrames(item.startTime, p.fps)
  const end = Math.max(start + 1, secToFrames(item.endTime, p.fps))
  const inF = secToFrames(item.startPosition, p.fps)
  const outF = Math.max(inF + 1, secToFrames(item.endPosition, p.fps))
  const meta = { clipId: item.clipId, track: item.track, speed: item.speed, decibel: item.decibel, ...(item.transform ? { transform: item.transform } : {}) }
  const media = item.type === 'audio'
    ? ['          <media>', '            <audio>', ...audioFormat('              '), '            </audio>', '          </media>']
    : ['          <media>', '            <video>', ...videoFormat(item.width, item.height, p.fps, '              '), '            </video>', '          </media>']
  return [
    `      <clipitem id="${esc(`${item.type}-clip-${index + 1}-${hash(item.clipId)}`)}">`,
    `        <!-- comfyreel metadata ${comment(JSON.stringify(meta))} -->`,
    `        <!-- original media url: ${comment(item.src)} -->`,
    `        <name>${esc(item.name)}</name>`,
    '        <enabled>TRUE</enabled>',
    `        <duration>${end - start}</duration>`,
    ...rate(p.fps, '        '),
    `        <start>${start}</start>`,
    `        <end>${end}</end>`,
    `        <in>${inF}</in>`,
    `        <out>${outF}</out>`,
    `        <file id="${esc(file.id)}">`,
    `          <name>${esc(file.name)}</name>`,
    `          <pathurl>${esc(file.url)}</pathurl>`,
    ...rate(p.fps, '          '),
    `          <duration>${secToFrames(item.sourceDuration, p.fps)}</duration>`,
    ...media,
    '        </file>',
    '        <sourcetrack>',
    `          <mediatype>${item.type}</mediatype>`,
    '        </sourcetrack>',
    ...(item.type === 'video' && item.speed !== 1 ? effect('Time Remap', 'timeremap', 'motion', 'video', [
      ...parameter('variablespeed', '0', '            '), ...parameter('speed', num(item.speed * 100), '            '),
      ...parameter('reverse', 'FALSE', '            '), ...parameter('frameblending', 'FALSE', '            '),
    ]) : []),
    ...(item.type === 'audio' ? effect('Audio Levels', 'audiolevels', 'audiolevels', 'audio', [
      '            <parameter>',
      '              <parameterid>level</parameterid>',
      '              <name>Level</name>',
      `              <value>${num(level(item, p))}</value>`,
      '            </parameter>',
    ]) : []),
    '      </clipitem>',
  ].join('\n')
}

function premiereXml(p: Project, paths: Map<string, string>) {
  const files = new Map<string, MediaFile>()
  for (const item of [...p.videoItems, ...p.audioItems]) {
    const key = `${item.type}:${item.src}`
    if (!files.has(key)) files.set(key, fileOf(item, files.size, paths.get(item.src)!))
  }
  const tracks = (items: Item[]) => tracksOf(items).map((track, i) => [
    '          <track>',
    ...track.map((item, j) => clipitem(item, p, 1000 * i + j, files.get(`${item.type}:${item.src}`)!)),
    `            <enabled>${track[0].trackHidden ? 'FALSE' : 'TRUE'}</enabled>`,
    '            <locked>FALSE</locked>',
    '          </track>',
  ].join('\n'))
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<!DOCTYPE xmeml>',
    '<xmeml version="5">',
    '  <project>',
    `    <name>${esc(`${p.name} Project`)}</name>`,
    '    <children>',
    '      <sequence id="comfyreel-sequence">',
    `        <name>${esc(p.name)}</name>`,
    `        <duration>${Math.max(1, secToFrames(p.duration, p.fps))}</duration>`,
    ...rate(p.fps, '        '),
    '        <timecode>', ...rate(p.fps, '          '), '          <string>00:00:00:00</string>', '          <frame>0</frame>', '          <displayformat>NDF</displayformat>', '        </timecode>',
    '        <media>',
    '          <video>',
    '            <format>', ...videoFormat(p.width, p.height, p.fps, '              '), '            </format>',
    ...tracks(p.videoItems),
    '          </video>',
    '          <audio>',
    '            <format>', ...audioFormat('              '), '            </format>',
    ...tracks(p.audioItems),
    '          </audio>',
    '        </media>',
    '      </sequence>',
    '    </children>',
    '  </project>',
    '</xmeml>',
    '',
  ].join('\n')
}

const script = (xml: string, linked: string) => `#!/bin/zsh
set -eu
cd -- "$(dirname -- "$0")"
if [ ! -d ${RESOURCES} ]; then
  echo "Resources folder not found. Unzip the whole archive before running this script."
  exit 1
fi
if ! command -v python3 >/dev/null 2>&1; then
  echo "python3 not found. Import ${xml} in Premiere Pro and relink the media to the Resources folder."
  exit 1
fi
python3 - ${shq(xml)} ${shq(linked)} <<'PY'
import sys
from pathlib import Path
from urllib.parse import quote

source, target = sys.argv[1:3]
base = "file://localhost" + quote(str(Path.cwd().resolve() / "Resources"), safe="/") + "/"
Path(target).write_text(Path(source).read_text(encoding="utf-8").replace("file://localhost/Resources/", base), encoding="utf-8")
PY
echo "Created ${linked}"
if open -b com.adobe.PremierePro ${shq(linked)} >/dev/null 2>&1; then
  echo "Opening ${linked} in Adobe Premiere Pro"
else
  echo "Premiere Pro was not found. Use File > Import in Premiere Pro to select ${linked}."
fi
`

export function premiereEntries(p: Project, paths: Map<string, string>): ZipEntry[] {
  const base = safeName(p.name)
  const xml = `${base}-premiere.xml`
  const linked = `${base}-premiere-linked.xml`
  const manifest = {
    generatedBy: 'comfyreel',
    assets: uniqueSources(p).map((x, index) => ({ index, type: x.type, name: x.name, src: x.src, packedPath: paths.get(x.src), note: t('nle.premiereAssetPacked') })),
  }
  const readme = [
    t('nle.premiereReadmeTitle'),
    '',
    t('nle.premiereReadme1'),
    t('nle.premiereReadme2', PREMIERE_SCRIPT, linked),
    t('nle.premiereReadme3', linked),
    t('nle.premiereReadme4', xml),
    t('nle.premiereReadme5'),
    '',
  ]
  return [
    { path: xml, data: premiereXml(p, paths) },
    { path: 'asset_manifest.json', data: JSON.stringify(manifest, null, 2) },
    { path: 'README.md', data: readme.join('\n') },
    { path: PREMIERE_SCRIPT, data: script(xml, linked), executable: true },
  ]
}
