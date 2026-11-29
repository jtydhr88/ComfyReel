import { T } from '../lib/env.mjs'
import { nodeOf, nodesOf, waitJob } from '../lib/fake.mjs'
import { expect, test } from '../lib/fixtures.mjs'
import { confirmAsk, saved, savedWhere, scriptArgs, until } from '../lib/story.mjs'

const modal = (page) => page.locator('.cr-sc-dialog')
const tools = (page) => page.locator('.cr-nt')

async function readyScript(reel) {
  const { id } = await reel.mcp('create_script', scriptArgs(reel.tag, 3, { aspect_ratio: '9:16' }))
  const { created } = await reel.mcp('script_action', { id, action: 'prepare_assets' })
  expect(created).toHaveLength(2)
  for (const a of created) await reel.done(a)
  return { id, assets: created }
}

async function groupOf(reel, id, kind) {
  const [group] = await savedWhere(reel, (n) => n.type === 'group' && n.data.scriptRef?.startsWith(`${id}:${kind}@`))
  const members = (await saved(reel)).nodes.filter((n) => n.parentId === group.id)
  return { group, members }
}

test('batch shot images make a shot group that runs Qwen Image with the shot prompts', async ({ reel, page }) => {
  await reel.start()
  const { id, assets } = await readyScript(reel)
  await reel.select(id)
  await tools(page).getByRole('button', { name: T('script.generateShots'), exact: true }).click()
  await expect(modal(page)).toContainText(T('sp.shotTitle'))
  const list = modal(page).locator('.cr-sb2-row')
  await expect(list).toHaveCount(3)
  await list.nth(0).locator('.cr-sb2-more').click()
  await expect(list.nth(0)).toHaveClass(/is-open/)
  await list.nth(2).locator('.cr-sc-box').click()
  await modal(page).getByRole('button', { name: T('sp.confirmShots', 2), exact: true }).click()
  await expect(modal(page)).toBeHidden()
  const { group, members } = await groupOf(reel, id, 'shots')
  expect(group.data.name).toBe(T('script.shotGroup', `雪夜 ${reel.tag}`))
  expect(members.map((m) => m.data.name).sort()).toEqual([T('sp.shotName', 1), T('sp.shotName', 2)])
  expect(members.every((m) => m.data.settings.ratio === '9:16')).toBe(true)
  const { links } = await reel.canvas()
  for (const m of members) for (const a of assets) expect(links).toContainEqual({ source: a, target: m.id })

  await expect(reel.node(group.id)).toHaveClass(/selected/)
  await reel.select(group.id)
  await tools(page).getByRole('button', { name: T('board.numbers'), exact: true }).click()
  await until(reel, group.id, (n) => n.data.shotNumbers)
  await expect(reel.node(members[0].id).locator('.cr-shot-no')).toHaveText(/^0[12]$/)
  await tools(page).getByRole('button', { name: T('groups.regenerate'), exact: true }).click()
  await expect(page.locator('.cr-ask-dialog')).toContainText(T('board.genAll'))
  await confirmAsk(page)
  for (const n of [1, 2]) {
    const job = await waitJob(`first frame ${n} ${reel.tag}`)
    expect(job.status).toBe('success')
    expect(JSON.stringify(job.prompt).toLowerCase()).toContain('qwen')
    expect(nodesOf(job, 'LoadImage').length).toBeGreaterThanOrEqual(2)
  }
  for (const m of members) await reel.done(m.id)
  await expect(page.locator('.cr-canvas-toast')).toContainText(T('board.regenPendingDone', 2))
})

test('batch videos check durations and run MiniMax H3 with references', async ({ reel, page }) => {
  await reel.start()
  const { id } = await readyScript(reel)
  await reel.select(id)
  await tools(page).getByRole('button', { name: T('script.generateVideos'), exact: true }).click()
  await expect(modal(page)).toContainText(T('sp.videoTitle'))
  const go = modal(page).getByRole('button', { name: T('sp.confirmVideos', 3), exact: true })
  const dur = modal(page).locator('.cr-sb2-dur input')
  await dur.nth(0).fill('20')
  await expect(modal(page).locator('.cr-sb2-dur').nth(0)).toHaveClass(/is-bad/)
  await expect(go).toBeDisabled()
  await expect(modal(page).locator('.cr-sb2-tip')).toHaveAttribute('title', T('sp.durationBlocked', 1))
  await dur.nth(0).fill('8')
  await expect(go).toBeEnabled()
  await go.click()
  const { group, members } = await groupOf(reel, id, 'videos')
  expect(group.data.name).toBe(T('script.videoGroup', `雪夜 ${reel.tag}`))
  const first = members.find((m) => m.data.name === T('sp.videoName', 1))
  expect(first.data.settings).toMatchObject({ duration: 8, mode: 'reference', ratio: '9:16', quality: 'fast' })
  expect(first.data.prompt).toContain(`motion 1 ${reel.tag}`)
  await reel.select(group.id)
  await tools(page).getByRole('button', { name: T('groups.regenerate'), exact: true }).click()
  await expect(page.locator('.cr-ask-dialog')).toContainText(T('groups.regenVideosPending', 3))
  await confirmAsk(page)
  const job = await waitJob(`motion 1 ${reel.tag}`)
  expect(job.status).toBe('success')
  expect(job.classes).toContain('MiniMaxH3ReferenceToVideo')
  expect(JSON.stringify(job.prompt)).toContain(`motion 1 ${reel.tag}`)
  expect(Object.values(job.prompt).some((n) => n.inputs?.value === 8 || n.inputs?.duration === 8)).toBe(true)
  for (const m of members) await reel.done(m.id)
  await expect(reel.node(group.id)).toBeVisible()
})

// Kokoro cannot read Chinese without its phonemiser, which this ComfyUI lacks: a Chinese line goes to the clone model (IndexTTS 2) with a built-in voice
test('voiceovers speak each dialogue line, Chinese ones through the clone model', async ({ reel, page }) => {
  await reel.start()
  const args = scriptArgs(reel.tag, 2)
  args.shots[1].dialogue = `小狐狸：晚安 ${reel.tag}`
  const { id } = await reel.mcp('create_script', args)
  const before = (await reel.canvas()).nodes
  await reel.select(id)
  await tools(page).getByRole('button', { name: T('script.generateVoiceovers'), exact: true }).click()
  const added = await reel.added(before, 2)
  expect(added.map((n) => n.name).sort()).toEqual([T('script.voiceName', 1), T('script.voiceName', 2)])
  const job = await waitJob(`晚安 ${reel.tag}`)
  expect(nodeOf(job, 'easy indexTTSGenerateSimple').inputs.text).toContain(`晚安 ${reel.tag}`)
  for (const n of added) await reel.done(n.id)
})

test('agent script actions: assets, chosen shots, missing videos, voiceovers', async ({ reel }) => {
  await reel.start()
  const { id } = await reel.mcp('create_script', scriptArgs(reel.tag, 3))
  await expect(reel.mcp('script_action', { id, action: 'generate_shots', shots: ['9'] })).rejects.toThrow(/no shot "9"/)
  await expect(reel.mcp('script_action', { id, action: 'dance' })).rejects.toThrow(/action must be one of/)
  const assets = await reel.mcp('script_action', { id, action: 'prepare_assets' })
  expect(assets.created).toHaveLength(2)
  const shots = await reel.mcp('script_action', { id, action: 'generate_shots', shots: ['2'] })
  expect(shots.created).toHaveLength(1)
  const shot = await reel.done(shots.created[0], { timeout: 90 })
  expect(shot.outputs.length).toBe(1)
  const job = await waitJob(`first frame 2 ${reel.tag}`)
  expect(JSON.stringify(job.prompt).toLowerCase()).toContain('qwen')
  const again = await reel.mcp('script_action', { id, action: 'generate_shots' })
  expect(again.created).toHaveLength(2)
  const videos = await reel.mcp('script_action', { id, action: 'generate_videos', shots: ['1'] })
  expect(videos.created).toHaveLength(1)
  const vjob = await waitJob(`motion 1 ${reel.tag}`, { timeout: 60000 })
  expect(vjob.classes.some((c) => c.startsWith('MiniMaxH3'))).toBe(true)
  const voices = await reel.mcp('script_action', { id, action: 'generate_voiceovers' })
  expect(voices.created).toHaveLength(1)
  const second = await reel.mcp('script_action', { id, action: 'generate_voiceovers' })
  expect(second.created).toHaveLength(0)
  for (const n of [...again.created, ...videos.created, ...voices.created]) await reel.done(n, { timeout: 90 })
  const info = await reel.info(id)
  expect(info.script).toMatchObject({ shots: 3, characters: ['c1 小狐狸'] })
})
