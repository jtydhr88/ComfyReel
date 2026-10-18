import { call, send } from '../platform/comfy/api'
import { studioPath, type StudioSettings } from './projects'
import type { Spec } from './spec'

export interface Version { title: string; capturedAt: number; settings: StudioSettings; spec: Spec }

export const listVersions = async (id: string) => (await call<{ versions: Version[] }>(studioPath(id, '/versions')))?.versions ?? []

export const saveVersion = (id: string, title: string, settings: StudioSettings, spec: Spec) => call<Version>(studioPath(id, '/versions'), send('POST', { title, settings, spec }))
