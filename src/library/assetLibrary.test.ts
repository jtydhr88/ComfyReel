import { afterEach, describe, expect, it, vi } from 'vitest'

import { serveReel } from '../__tests__/reelApi'
import { addAssetFolder, addAssetTag, canNest, folderPath, loadAssetLibrary, tagClash, tagLabel, tagList, useAssetLibrary } from './assetLibrary'

afterEach(() => vi.mocked(fetch).mockReset())

describe('asset folders', () => {
  it('lists the folders of the asset library and adds new ones there, at most three deep', async () => {
    const reel = serveReel({ folders: [{ id: 'shots', name: 'Shots', root: null, parent: null }] })
    await loadAssetLibrary()
    expect(reel.requests[0].path).toBe('/api/comfyreel/folders?scope=assets')
    const wide = await addAssetFolder('Wide', 'shots')
    const close = await addAssetFolder('Close', wide)
    expect(reel.requests.find((r) => r.method === 'POST')!.body).toEqual({ scope: 'assets', name: 'Wide', root: null, parent: 'shots' })
    expect(folderPath(close).map((f) => f.name)).toEqual(['Shots', 'Wide', 'Close'])
    expect([canNest(undefined), canNest('shots'), canNest(wide), canNest(close)]).toEqual([true, true, true, false])
    await expect(addAssetFolder('Too deep', close)).rejects.toThrow('folders nest at most 3 levels')
    expect(useAssetLibrary.getState().folders).toHaveLength(3)
  })
})

describe('asset tags', () => {
  it('puts the default tags named after the types before the user\'s own', async () => {
    serveReel()
    useAssetLibrary.setState({ tags: ['mine'] })
    expect(tagList()).toEqual(['character', 'scene', 'prop', 'style', 'audio', 'other', 'mine'])
    expect([tagLabel('prop'), tagLabel('mine')]).toEqual(['massets.type.prop', 'mine'])
    expect([tagClash('mine'), tagClash('massets.type.scene'), tagClash('style'), tagClash('new')]).toEqual(['mine', 'scene', 'style', undefined])
    await addAssetTag('new')
    expect(useAssetLibrary.getState().tags).toEqual(['mine', 'new'])
  })
})
