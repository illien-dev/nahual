import type { BrowserContext, Page, Worker } from '@playwright/test'
import { expect, launch, settings, test, Ui } from './fixtures.ts'

/** Opens the popup in a tab, as if it were over `page`. The automation protocol does not reach the real one. */
async function popup(context: BrowserContext, worker: Worker, page?: Page): Promise<Page> {
  const tab = await worker.evaluate(async (url) => (await chrome.tabs.query({})).find((t) => t.url === url) ?? null, page?.url())
  const popup = await context.newPage()
  await popup.addInitScript((tab) => {
    chrome.tabs.query = (async () => [tab]) as never
  }, tab)
  await popup.setViewportSize({ width: 372, height: 700 })
  await popup.goto(new URL('popup.html', worker.url()).href)
  await popup.locator('main > *').first().waitFor()
  return popup
}

const stored = (worker: Worker) => worker.evaluate(async () => ({ ...(await chrome.storage.sync.get()), ...(await chrome.storage.local.get()) }) as Record<string, any>)
const IMAGE = 'width:640px;height:480px;display:block'

test.beforeEach(({ browserWithExtension: { worker } }) => settings(worker))

test('the format and quality for downloads are saved and used', async ({ page, context, browserWithExtension: { worker, server } }) => {
  await page.goto(server.page(`<img id=t src="${server.img('img/photo.jpg')}" style="${IMAGE}">`))
  const panel = await popup(context, worker, page)
  await panel.getByLabel('Format when downloading').selectOption('WebP')
  const quality = panel.getByLabel('Quality when downloading')
  await quality.fill('60')
  await expect(panel.getByText('60%')).toBeVisible()
  await expect.poll(async () => (await stored(worker)).save).toEqual({ fmt: 'WebP', q: 60, png: 0 })
  await panel.getByLabel('Format when downloading').selectOption('PNG')
  await panel.getByLabel('Quality when downloading').selectOption('Small')
  await expect.poll(async () => (await stored(worker)).save).toEqual({ fmt: 'PNG', q: 60, png: 2 })
  await panel.getByLabel('Format when downloading').selectOption('Original')
  await expect(panel.getByText('Not recompressed')).toBeVisible()
  await panel.close()
  const ui = new Ui(worker, page)
  await ui.hover('#t')
  await expect.poll(() => ui.names()).toEqual(['Copy as PNG', 'Download as JPG', 'More formats and quality'])
})

test('without the helper only PNG can be the copy format, and it can be installed', async ({ page, context, browserWithExtension: { worker, server } }) => {
  await page.goto(server.page('text'))
  const panel = await popup(context, worker, page)
  const format = panel.getByLabel('Format when copying')
  await expect(format.locator('option:not([disabled])')).toHaveText(['PNG'])
  await expect(panel.getByText('Other formats need the helper app.')).toBeVisible()
  await panel.getByLabel('Quality when copying').selectOption('Balanced')
  await expect.poll(async () => (await stored(worker)).copy).toEqual({ fmt: 'PNG', q: 85, png: 1 })
  const install = context.waitForEvent('page')
  await panel.getByRole('button', { name: 'Install' }).click()
  const tab = await install
  expect(tab.url()).toMatch(/\/install\.html$/)
  await tab.close()
})

test('the position and the smallest size are saved and used', async ({ page, context, browserWithExtension: { worker, server } }) => {
  await page.goto(server.page(`<img id=t src="${server.img('img/photo.jpg')}" style="width:400px;height:150px;display:block">`))
  const panel = await popup(context, worker, page)
  await panel.getByRole('button', { name: 'Bottom left' }).click()
  await expect(panel.getByRole('button', { name: 'Bottom left' })).toHaveAttribute('aria-pressed', 'true')
  await panel.getByLabel('Minimum image size').fill('160')
  await expect(panel.getByText('160 px')).toBeVisible()
  await expect.poll(() => stored(worker)).toMatchObject({ corner: 'bl', min: 160 })
  const ui = new Ui(worker, page)
  await page.mouse.move(200, 100)
  await page.waitForTimeout(250)
  expect(await ui.snapshot()).toBeNull()
  await panel.getByLabel('Minimum image size').fill('100')
  await expect.poll(() => stored(worker)).toMatchObject({ min: 100 })
  await panel.close()
  await ui.hover('#t')
  await expect.poll(async () => (await ui.snapshot())?.bar).toMatchObject({ left: 12, bottom: 138 })
})

test('the language changes at once', async ({ page, context, browserWithExtension: { worker, server } }) => {
  await page.goto(server.page('text'))
  const panel = await popup(context, worker, page)
  await expect(panel.getByLabel('Language')).toHaveValue('auto')
  await expect(panel.getByLabel('Language').locator('option').first()).toHaveText('Automatic (English)')
  await panel.getByLabel('Language').selectOption('es')
  await expect(panel.getByText('Al descargar', { exact: true })).toBeVisible()
  await expect(panel.locator('html')).toHaveAttribute('lang', 'es')
  await expect(panel.getByLabel('Idioma').locator('option').first(), 'the browser still speaks English').toHaveText('Automático (inglés)')
  await panel.getByLabel('Idioma').selectOption('auto')
  await expect(panel.getByText('When downloading', { exact: true })).toBeVisible()
})

test('the site switch turns the button off and on', async ({ page, context, browserWithExtension: { worker, server } }) => {
  await page.goto(server.page(`<img id=t src="${server.img('img/photo.jpg')}" style="${IMAGE}">`))
  const ui = new Ui(worker, page)
  const panel = await popup(context, worker, page)
  await expect(panel.getByText('localhost')).toBeVisible()
  await panel.getByRole('switch', { name: 'On for this site' }).click()
  await expect(panel.getByRole('switch')).toHaveAttribute('aria-checked', 'false')
  await panel.close()
  await page.reload()
  await page.mouse.move(300, 300)
  await page.waitForTimeout(250)
  expect(await ui.snapshot()).toBeNull()
  const again = await popup(context, worker, page)
  await again.getByRole('switch').click()
  await again.close()
  await page.reload()
  await ui.hover('#t')
  await ui.expect({ chip: 'Original JPG' })
})

test('pages of the browser cannot be switched', async ({ page, context, browserWithExtension: { worker } }) => {
  await page.goto('chrome://version')
  const panel = await popup(context, worker, page)
  await expect(panel.getByText('Not available on this page')).toBeVisible()
  await expect(panel.getByRole('switch')).toBeDisabled()
})

test('the shortcuts shown are the ones in the browser', async ({ page, context, browserWithExtension: { worker, server } }) => {
  await page.goto(server.page('text'))
  const panel = await popup(context, worker, page)
  await expect(panel.locator('kbd')).toHaveText(['Alt', 'C', 'Alt', 'S'])
  const opened = context.waitForEvent('page')
  await panel.getByRole('button', { name: 'Change shortcuts' }).click()
  expect((await opened).url()).toContain('extensions/shortcuts')
  await (await opened).close()
})

test('everything can be used with the keyboard without losing the place', async ({ page, context, browserWithExtension: { worker, server } }) => {
  await page.goto(server.page('text'))
  const panel = await popup(context, worker, page)
  await panel.getByLabel('Format when downloading').focus()
  await panel.keyboard.press('ArrowDown')
  await expect.poll(async () => (await stored(worker)).save?.fmt).toBe('JPG')
  await expect(panel.getByLabel('Format when downloading')).toBeFocused()
})

test('the popup is in Spanish in a browser in Spanish', async () => {
  const { context, worker, close } = await launch('es-ES')
  try {
    const panel = await popup(context, worker)
    await expect(panel.getByText('Al copiar', { exact: true })).toBeVisible()
    await expect(panel.getByLabel('Idioma').locator('option').first()).toHaveText('Automático (español)')
  } finally {
    await close()
  }
})
