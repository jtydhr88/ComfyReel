import { llmUser, openAgent, panel, turn } from '../lib/agent.mjs'
import { FAKE, T } from '../lib/env.mjs'
import { comfy } from '../lib/reel.mjs'
import { expect, test } from '../lib/fixtures.mjs'

const dialog = (page) => page.locator('.cr-bot-settings')

async function openSettings(page) {
  const loaded = page.waitForResponse((r) => r.url().endsWith('/comfyreel/settings') && r.request().method() === 'GET')
  await panel(page).getByTitle(T('director.settingsTitle')).click()
  await expect(dialog(page)).toBeVisible()
  await loaded
  await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => setTimeout(resolve, 100))))
  return dialog(page)
}

const pref = (d, title) => d.locator('.cr-pref', { hasText: title }).locator('input')

test('settings: autonomy, auto-run and sound are remembered and shape the next chat', async ({ reel, page }) => {
  await reel.start()
  await openAgent(page)
  const d = await openSettings(page)
  await expect(d.locator('.cr-form-row', { hasText: 'Local LLM' }).locator('small')).toHaveText('fake-llm')
  await expect(d.locator('.cr-form-field', { hasText: T('bot.setting.bot-local-llm-url') }).locator('input')).toHaveValue(`${FAKE}/v1`)
  await expect(d.getByRole('radio', { name: new RegExp(T('agent.autonomy.balanced')) })).toHaveAttribute('aria-checked', 'true')
  await d.getByRole('radio', { name: new RegExp(T('agent.autonomy.high')) }).click()
  await expect(d.getByRole('radio', { name: new RegExp(T('agent.autonomy.high')) })).toHaveAttribute('aria-checked', 'true')
  await pref(d, T('director.autoRun')).check({ force: true })
  await pref(d, T('director.sound')).uncheck({ force: true })
  await d.locator('header button').click()
  await expect(dialog(page)).toHaveCount(0)
  const prefs = await page.evaluate(() => JSON.parse(localStorage.getItem('comfyreel.director')))
  expect(prefs).toMatchObject({ autonomy: 'high', runMode: 'auto', sound: false })
  await turn(page, `AGT问候 自主 ${reel.tag}`)
  expect(await llmUser(`AGT问候 自主 ${reel.tag}`)).toContain('[Autonomy: high.')
  await panel(page).getByTitle(T('bot.newChat')).click()
  await expect(page.locator('.cr-gen-bar').getByTitle(T('director.run.auto'))).toBeVisible()
  const again = await openSettings(page)
  await expect(pref(again, T('director.autoRun'))).toBeChecked()
  await page.locator('.cr-dialog-mask').click({ position: { x: 5, y: 5 } })
  await expect(dialog(page)).toHaveCount(0)
})

test('settings: an agent switch is saved to the server and can be switched back', async ({ reel, page }) => {
  await reel.start()
  await openAgent(page)
  const before = !!(await comfy('/comfyreel/settings'))['bot-web-search']
  try {
    const d = await openSettings(page)
    const box = d.locator('.cr-check', { hasText: T('bot.setting.bot-web-search') }).locator('input')
    await expect(box).toBeChecked({ checked: before })
    await box.setChecked(!before)
    await d.getByRole('button', { name: T('bot.save') }).click()
    await expect(dialog(page)).toHaveCount(0)
    expect((await comfy('/comfyreel/settings'))['bot-web-search']).toBe(!before)
    const back = await openSettings(page)
    await back.locator('.cr-check', { hasText: T('bot.setting.bot-web-search') }).locator('input').setChecked(before)
    await back.getByRole('button', { name: T('bot.save') }).click()
    await expect(dialog(page)).toHaveCount(0)
    expect(!!(await comfy('/comfyreel/settings'))['bot-web-search']).toBe(before)
  } finally {
    await comfy('/comfyreel/settings', { method: 'PUT', body: { 'bot-web-search': before } })
  }
})

test('a disabled agent says so and points to its settings', async ({ reel, page }) => {
  await page.route('**/comfyreel/bot/status', async (route) => {
    const res = await route.fetch()
    await route.fulfill({ response: res, json: { ...(await res.json()), enabled: false } })
  })
  await reel.start()
  await page.getByRole('button', { name: T('director.name'), exact: true }).click()
  const agent = panel(page)
  await expect(agent.locator('.cr-agent-empty p')).toHaveText(T('bot.disabled'))
  await agent.getByRole('button', { name: T('bot.openSettings') }).click()
  await expect(dialog(page)).toBeVisible()
})

test('the notification tip can be dismissed for good', async ({ reel, page }) => {
  await reel.start()
  await openAgent(page)
  const tip = page.locator('.cr-notify-tip')
  test.skip(!(await tip.isVisible()), 'browser notification permission is already decided')
  await expect(tip).toContainText(T('director.notifyTip'))
  await tip.locator('button').last().click()
  await expect(tip).toHaveCount(0)
  await reel.open()
  await openAgent(page)
  await expect(tip).toHaveCount(0)
})

test('the model of the default agent is picked in settings and shown by the chat picker', async ({ reel, page }) => {
  await reel.start()
  await openAgent(page)
  const d = await openSettings(page)
  const model = d.locator('.cr-form-field', { hasText: T('director.model') }).locator('select')
  await expect(model.locator('option')).toHaveText([T('bot.defaultModel'), 'fake-llm'])
  await model.selectOption('fake-llm')
  await d.locator('.cr-nt-apply').click()
  await expect(dialog(page)).toHaveCount(0)
  try {
    expect((await comfy('/comfyreel/settings'))['bot-model-local-llm']).toBe('fake-llm')
    await expect(page.locator('.cr-agent-picked')).toHaveText('fake-llm')
  } finally {
    await comfy('/comfyreel/settings', { method: 'PUT', body: { 'bot-model-local-llm': '' } })
  }
})
