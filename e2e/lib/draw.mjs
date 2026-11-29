async function boxOf(locator) {
  await locator.waitFor()
  const box = await locator.boundingBox()
  if (!box) throw new Error('element has no box')
  return box
}

export async function stroke(page, locator, from = [0.3, 0.4], to = [0.6, 0.6]) {
  const b = await boxOf(locator)
  const x = (f) => b.x + b.width * f[0]
  const y = (f) => b.y + b.height * f[1]
  await page.mouse.move(x(from), y(from))
  await page.mouse.down()
  for (let i = 1; i <= 8; i++) await page.mouse.move(x(from) + ((x(to) - x(from)) * i) / 8, y(from) + ((y(to) - y(from)) * i) / 8)
  await page.mouse.up()
}

export async function clickAt(page, locator, at = [0.5, 0.5]) {
  const b = await boxOf(locator)
  await page.mouse.click(b.x + b.width * at[0], b.y + b.height * at[1])
}
