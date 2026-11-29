import { T } from '../lib/env.mjs'
import { expect, test } from '../lib/fixtures.mjs'
import { llmMark, llmSince, savedWhere, sysText, until } from '../lib/story.mjs'

const doc = (tag) => [
  '# 大纲', `狐狸找灯笼的故事 ${tag}`,
  '# 人物', '## 小狐狸', '橙色的小狐狸',
  '# 场景', '## 雪林', '夜晚的松林',
  '# 第1集', '## 开场', '小狐狸在雪林醒来。', '它看见远处的灯笼。',
  '# 第2集', '小狐狸叼起灯笼。',
].join('\n')

async function screenplay(reel) {
  return reel.add('script', { name: `雪夜剧本${reel.tag}`, text: doc(reel.tag) })
}

async function openEditor(reel, page, id) {
  await reel.select(id)
  await page.locator('.cr-nt').getByRole('button', { name: T('screenplay.openEditor'), exact: true }).click()
  const editor = page.locator('.cr-sp-editor')
  await expect(editor).toBeVisible()
  return editor
}

test('agent reads and writes sections, the user reviews hunks and sections', async ({ reel, page }) => {
  await reel.start()
  const id = await screenplay(reel)
  await expect(reel.node(id)).toContainText(T('screenplay.summary', 2))
  const list = await reel.mcp('read_screenplay', { id })
  expect(list.sections.map((s) => [s.section, s.kind])).toEqual([['大纲', 'outline'], ['人物', 'character'], ['场景', 'location'], ['第1集', 'episode'], ['第2集', 'episode']])
  const ep = await reel.mcp('read_screenplay', { id, section: '第1集' })
  expect(ep.text).toContain('它看见远处的灯笼。')
  await expect(reel.mcp('read_screenplay', { id, section: '第9集' })).rejects.toThrow(/no section/)
  await expect(reel.mcp('write_screenplay', { id, section: '第3集', text: '# 第4集\nx' })).rejects.toThrow(/one section body/)
  await expect(reel.mcp('write_screenplay', { id, section: '第3集', text: 'x', after: '第9集' })).rejects.toThrow(/to put it after/)

  const changed = await reel.mcp('write_screenplay', { id, section: '第1集', text: '## 开场\n小狐狸在雪林醒来。\n它追着萤火虫跑。' })
  expect(changed.status).toBe('replaced')
  const added = await reel.mcp('write_screenplay', { id, section: '第3集', text: '小狐狸回家。', after: '第2集' })
  expect(added).toMatchObject({ status: 'added', sections: ['大纲', '人物', '场景', '第1集', '第2集', '第3集'] })
  expect((await reel.mcp('read_screenplay', { id })).sections.find((s) => s.section === '第1集').unreviewed).toBe(true)
  await expect(reel.node(id)).toContainText(T('screenplay.toReview', 1))

  const editor = await openEditor(reel, page, id)
  const toc = editor.locator('.cr-sp-toc')
  await expect(toc.locator('button.is-changed')).toHaveText(/第1集/)
  await toc.getByRole('button', { name: '第1集' }).click()
  const hunk = editor.locator('.cr-sp-hunk')
  await expect(hunk).toHaveCount(1)
  await expect(hunk.locator('.is-del')).toContainText('它看见远处的灯笼。')
  await expect(hunk.locator('.is-add')).toContainText('它追着萤火虫跑。')
  await hunk.getByRole('button', { name: T('screenplay.reject'), exact: true }).click()
  let node = await until(reel, id, (n) => n.data.text === n.data.accepted)
  expect(node.data.text).toContain('它看见远处的灯笼。')
  expect(node.data.text).toContain('# 第3集\n小狐狸回家。')

  await reel.mcp('write_screenplay', { id, section: '第1集', text: '## 开场\n小狐狸在雪林醒来。\n它追着萤火虫跑。' })
  await editor.getByRole('button', { name: T('screenplay.acceptSection'), exact: true }).click()
  node = await until(reel, id, (n) => n.data.accepted.includes('萤火虫'))
  expect(node.data.text).toBe(node.data.accepted)

  await reel.mcp('write_screenplay', { id, section: '大纲', text: `新的大纲 ${reel.tag}` })
  await reel.mcp('write_screenplay', { id, section: '第2集', text: '小狐狸把灯笼挂在树上。' })
  const bar = editor.locator('.cr-sp-review')
  await expect(bar).toContainText('/2')
  await bar.getByTitle(T('screenplay.nextChange')).click()
  await expect(toc.locator('button.is-active')).toHaveText(/大纲/)
  await bar.getByTitle(T('screenplay.nextChange')).click()
  await expect(toc.locator('button.is-active')).toHaveText(/第2集/)
  await bar.getByTitle(T('screenplay.prevChange')).click()
  await bar.getByRole('button', { name: T('screenplay.rejectAll'), exact: true }).click()
  node = await until(reel, id, (n) => n.data.text === n.data.accepted)
  expect(node.data.text).toContain(`狐狸找灯笼的故事 ${reel.tag}`)
  await reel.mcp('write_screenplay', { id, section: '第2集', text: '小狐狸把灯笼挂在树上。' })
  await bar.getByRole('button', { name: T('screenplay.acceptAll'), exact: true }).click()
  node = await until(reel, id, (n) => n.data.accepted.includes('挂在树上'))
  await expect(bar).toBeHidden()
})

test('edit a section by hand, jump in the outline, download the markdown', async ({ reel, page }) => {
  await reel.start()
  const id = await screenplay(reel)
  await reel.mcp('focus', { ids: [id] })
  await reel.node(id).locator('.cr-sp-card-toc').getByRole('button', { name: '第2集' }).click()
  await expect(reel.node(id).locator('.cr-sp-card-text')).toContainText('小狐狸叼起灯笼。')
  await reel.node(id).locator('.cr-sp-card-edit').click()
  const editor = page.locator('.cr-sp-editor')
  await expect(editor).toBeVisible()
  await editor.locator('.cr-sp-toc').getByRole('button', { name: '第1集' }).click()
  await expect(editor.locator('.cr-sp-outline button')).toHaveText('开场')
  await editor.locator('.cr-sp-outline button').click()
  const rich = editor.locator('.cr-sp-rich')
  await rich.getByText('它看见远处的灯笼。').click()
  await page.keyboard.press('End')
  await page.keyboard.type(`手写的一句${reel.tag}`)
  const node = await until(reel, id, (n) => n.data.text.includes(`手写的一句${reel.tag}`))
  expect(node.data.accepted).toBe(node.data.text)
  await editor.locator('.cr-sp-head .cr-sc-close').click()
  await expect(editor).toBeHidden()

  await reel.select(id)
  const download = page.waitForEvent('download')
  await page.locator('.cr-nt').getByRole('button', { name: T('script.download'), exact: true }).click()
  const file = await download
  expect(file.suggestedFilename()).toBe(`雪夜剧本${reel.tag}.md`)
  const md = (await (await file.createReadStream()).toArray()).join('')
  expect(md).toContain(`手写的一句${reel.tag}`)
  expect(md.startsWith('# 大纲')).toBe(true)
})

test('storyboard one episode into a text and a script node with the cast', async ({ reel, page }) => {
  await reel.start()
  const id = await screenplay(reel)
  await reel.select(id)
  const since = await llmMark()
  await page.locator('.cr-nt').getByRole('button', { name: T('screenplay.storyboard') }).click()
  await page.locator('.cr-sp-menu').getByRole('button', { name: '第1集', exact: true }).click()
  const [text] = await savedWhere(reel, (n) => n.type === 'text' && n.data.name === '第1集')
  expect(text.data.text).toBe('# 第1集\n## 开场\n小狐狸在雪林醒来。\n它看见远处的灯笼。')
  const [script] = await savedWhere(reel, (n) => n.type === 'script' && n.data.name === `雪夜剧本${reel.tag} · 第1集`)
  // the node's prompt shows only the instruction; the cast travels as data
  expect(script.data.prompt).toBe(T('shots.storyPrompt'))
  const done = await reel.done(script.id)
  expect(done.shots).toBe(2)
  const [req] = await llmSince(since, (e) => e.rule === 'storyboard' && sysText(e).includes('Take the characters, scenes and props this episode needs'))
  expect(sysText(req)).toContain('小狐狸在雪林醒来')
  expect(sysText(req)).toContain('{"characters":[{"id":"c1","name":"小狐狸","description":"橙色的小狐狸"}],"scenes":[{"id":"s1","name":"雪林"')
  const { links } = await reel.canvas()
  expect(links).toContainEqual({ source: id, target: text.id })
  expect(links).toContainEqual({ source: text.id, target: script.id })
})

test('hand the screenplay to the director and ask about a selection', async ({ reel, page }) => {
  await reel.start()
  const id = await screenplay(reel)
  await reel.select(id)
  let since = await llmMark()
  await page.locator('.cr-nt').getByRole('button', { name: T('screenplay.images') }).click()
  await expect(page.locator('.cr-sp-menu button')).toHaveText([T('screenplay.image.character'), T('screenplay.image.location')])
  await page.locator('.cr-sp-menu').getByRole('button', { name: T('screenplay.image.character'), exact: true }).click()
  // the handoff opens a new chat with the request in the composer and the screenplay attached; the user sends it
  const composer = page.locator('.cr-agent .cr-gen-prompt')
  await expect(composer).toHaveValue(T('screenplay.handoff.character'))
  await page.locator('.cr-agent .cr-gen-go').click()
  let [req] = await llmSince(since, (e) => sysText(e).includes(T('screenplay.handoff.character')))
  expect(sysText(req)).toContain(`[Referenced nodes: ${id}`)
  expect(sysText(req)).toContain('第1集 (episode)')

  since = await llmMark()
  const editor = await openEditor(reel, page, id)
  await editor.locator('.cr-sp-toc').getByRole('button', { name: '第1集' }).click()
  await editor.locator('.cr-sp-rich').getByText('它看见远处的灯笼。').click({ clickCount: 3 })
  const ask = page.locator('.cr-sp-ask')
  await expect(ask).toBeVisible()
  await ask.locator('input').fill(`写得更紧张 ${reel.tag}`)
  await ask.locator('input').press('Enter')
  await expect(page.locator('.cr-sp-sent')).toHaveText(T('screenplay.sent'), { timeout: 30000 })
  ;[req] = await llmSince(since, (e) => sysText(e).includes(`写得更紧张 ${reel.tag}`))
  expect(sysText(req)).toContain('[Selected text in section "第1集" of this screenplay')
  expect(sysText(req)).toContain('它看见远处的灯笼。')

  await editor.locator('.cr-sp-rich').getByText('小狐狸在雪林醒来。').click({ clickCount: 3 })
  await ask.locator('input').fill('加一句台词')
  await ask.getByRole('button', { name: T('screenplay.addToChat'), exact: true }).click()
  await expect(editor).toBeHidden()
  await expect(page.locator('.cr-bot textarea, .cr-agent textarea').first()).toHaveValue(/加一句台词/)
})
