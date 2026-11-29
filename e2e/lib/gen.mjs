import { expect } from '@playwright/test'

export const bar = (page) => page.locator('.cr-gen .cr-gen-bar')

export async function pickModel(page, label) {
  await bar(page).locator('.cr-gen-pick').first().click()
  await page.locator('.cr-model-menu .cr-model-item', { hasText: label }).first().click()
}

export async function pickMode(page, label) {
  await bar(page).locator('.cr-gen-pick').nth(1).click()
  await page.locator('.cr-mode-menu button', { hasText: label }).first().click()
}

export async function setting(page, title, value) {
  const menu = page.locator('.cr-settings')
  if (!(await menu.isVisible())) await bar(page).locator('.cr-gen-pick').last().click()
  const section = menu.locator('section').filter({ has: page.locator('h4', { hasText: title }) }).first()
  await expect(section).toBeVisible()
  if (typeof value === 'number' && await section.locator('input[type=number]').count()) {
    await section.locator('input[type=number]').fill(String(value))
    return
  }
  await section.getByRole('button', { name: String(value), exact: true }).click()
}


export async function typePrompt(page, text) {
  const box = page.locator('.cr-gen [contenteditable=true], .cr-gen textarea').first()
  await box.click()
  await page.keyboard.press('Control+A')
  await page.keyboard.type(text)
}
