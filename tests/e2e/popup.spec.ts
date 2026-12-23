import type { BrowserContext, Page, Worker } from '@playwright/test'
import { expect, launch, pick, settings, test, Ui } from './fixtures.ts'

/** Opens the popup in a tab, as if it were over `page`. The automation protocol does not reach the real one. */
async function popup(context: BrowserContext, worker: Worker, page?: Page): Promise<Page> {
  const tab = await worker.evaluate(async (url) => (await chrome.tabs.query({})).find((t) => t.url === url) ?? null, page?.url())
  const popup = await context.newPage()
  await popup.addInitScript((tab) => {
    chrome.tabs.query = (async () => [tab]) as never
  }, tab)
  await popup.setViewportSize({ width: 372, height: 600 })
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
  await pick(panel, 'Format when downloading', 'WebP')
  const quality = panel.getByRole('slider', { name: 'Quality when downloading' })
  await quality.focus()
  for (const key of ['PageDown', 'PageDown', 'ArrowLeft', 'ArrowDown', 'ArrowLeft', 'ArrowLeft', 'ArrowLeft']) await panel.keyboard.press(key)
  await expect(quality).toHaveAttribute('aria-valuetext', '60%')
  await expect(panel.getByText('60%')).toBeVisible()
  await expect.poll(async () => (await stored(worker)).save).toEqual({ fmt: 'WebP', q: 60, png: 0 })
  await pick(panel, 'Format when downloading', 'PNG')
  await pick(panel, 'Quality when downloading', 'Small')
  await expect.poll(async () => (await stored(worker)).save).toEqual({ fmt: 'PNG', q: 60, png: 2 })
  await pick(panel, 'Format when downloading', 'Original format')
  await expect(panel.getByText('Not recompressed')).toBeVisible()
  await panel.close()
  const ui = new Ui(worker, page)
  await ui.hover('#t')
  await expect.poll(() => ui.names()).toEqual(['Copy as PNG', 'Download as JPG', 'More formats and quality'])
})

test('without the helper the other copy formats lead to it', async ({ page, context, browserWithExtension: { worker, server } }) => {
  await page.goto(server.page('text'))
  const panel = await popup(context, worker, page)
  await expect(panel.getByText('Other formats need the helper app.')).toBeVisible()
  await pick(panel, 'Quality when copying', 'Balanced')
  await expect.poll(async () => (await stored(worker)).copy).toEqual({ fmt: 'PNG', q: 85, png: 1 })
  await panel.getByRole('combobox', { name: 'Format when copying' }).click()
  await expect(panel.getByRole('option').first()).toHaveText('PNG')
  const others = panel.getByRole('group', { name: 'Need the helper app' }).getByRole('option')
  await expect(others).toHaveText(['Original format', 'JPG', 'WebP', 'AVIF', 'GIF', 'TIFF', 'BMP', 'ICO'])
  const install = context.waitForEvent('page')
  await others.getByText('WebP').click()
  const tab = await install
  expect(tab.url()).toMatch(/\/install\.html\?format=WebP$/)
  await tab.close()
  expect((await stored(worker)).copy.fmt, 'it still cannot be copied').toBe('PNG')
})

test('the helper can be installed from its own link', async ({ page, context, browserWithExtension: { worker, server } }) => {
  await page.goto(server.page('text'))
  const panel = await popup(context, worker, page)
  const install = context.waitForEvent('page')
  await panel.getByRole('button', { name: 'Install' }).click()
  const tab = await install
  expect(tab.url()).toMatch(/\/install\.html$/)
  await tab.close()
})

test('with the helper every format can be chosen for copying', async ({ page, context, browserWithExtension: { worker, server } }) => {
  await settings(worker, {}, { helper: true })
  await page.goto(server.page('text'))
  const panel = await popup(context, worker, page)
  // Opening it asks for the helper, which is missing here.
  await expect(panel.getByText('Other formats need the helper app.')).toBeVisible()
  await worker.evaluate(() => chrome.storage.local.set({ helper: true }))
  await expect(panel.getByText('Other formats need the helper app.')).toBeHidden()
  await pick(panel, 'Format when copying', 'TIFF')
  await expect.poll(async () => (await stored(worker)).copy.fmt).toBe('TIFF')
  await expect(panel.getByRole('combobox', { name: 'Format when copying' })).toHaveText('TIFF')
})

for (const lang of ['en', 'es'] as const)
  test(`everything fits in the window of the browser without scrolling (${lang})`, async ({ page, context, browserWithExtension: { worker, server } }) => {
    await settings(worker, { lang })
    await page.goto(server.page('text'))
    const panel = await popup(context, worker, page)
    const { width, height } = await panel.evaluate(() => ({ width: document.documentElement.scrollWidth, height: document.documentElement.scrollHeight }))
    expect(width).toBe(372)
    // The browser does not make these windows any taller.
    expect(await panel.evaluate(() => document.querySelector('main')!.offsetHeight)).toBeLessThanOrEqual(600)
    expect(height).toBeLessThanOrEqual(600)
    const lists = panel.getByRole('combobox')
    expect(await lists.count()).toBe(5)
    for (const list of await lists.all()) {
      await list.click()
      const box = (await panel.getByRole('listbox').boundingBox())!
      const button = (await list.boundingBox())!
      expect(box.y >= button.y + button.height || box.y + box.height <= button.y, 'next to its button').toBe(true)
      expect(Math.min(box.x, box.y, 372 - box.x - box.width, 600 - box.y - box.height)).toBeGreaterThanOrEqual(0)
      await panel.keyboard.press('Escape')
      await expect(panel.getByRole('listbox')).toBeHidden()
    }
  })

test('the position and the smallest size are saved and used', async ({ page, context, browserWithExtension: { worker, server } }) => {
  await page.goto(server.page(`<img id=t src="${server.img('img/photo.jpg')}" style="width:400px;height:150px;display:block">`))
  const panel = await popup(context, worker, page)
  await panel.getByRole('button', { name: 'Bottom left' }).click()
  await expect(panel.getByRole('button', { name: 'Bottom left' })).toHaveAttribute('aria-pressed', 'true')
  const size = panel.getByRole('slider', { name: 'Minimum image size' })
  const box = (await size.boundingBox())!
  await panel.mouse.move(box.x + 60, box.y + box.height / 2)
  await panel.mouse.down()
  await panel.mouse.move(box.x + box.width + 50, box.y - 40, { steps: 3 })
  await expect(panel.getByText('200 px')).toBeVisible()
  expect((await stored(worker)).min, 'saved when released').toBeUndefined()
  await panel.mouse.up()
  await expect.poll(() => stored(worker)).toMatchObject({ min: 200 })
  for (let i = 0; i < 4; i++) await panel.keyboard.press('PageDown')
  await expect(panel.getByText('160 px')).toBeVisible()
  await expect.poll(() => stored(worker)).toMatchObject({ corner: 'bl', min: 160 })
  const ui = new Ui(worker, page)
  await page.mouse.move(200, 100)
  await page.waitForTimeout(250)
  expect(await ui.snapshot()).toBeNull()
  for (let i = 0; i < 6; i++) await panel.keyboard.press('PageDown')
  await expect.poll(() => stored(worker)).toMatchObject({ min: 100 })
  await panel.close()
  await ui.hover('#t')
  await expect.poll(async () => (await ui.snapshot())?.bar).toMatchObject({ left: 12, bottom: 138 })
})

test('the language changes at once', async ({ page, context, browserWithExtension: { worker, server } }) => {
  await page.goto(server.page('text'))
  const panel = await popup(context, worker, page)
  await expect(panel.getByRole('combobox', { name: 'Language' })).toHaveText('Automatic (English)')
  await pick(panel, 'Language', 'Español')
  await expect(panel.getByText('Al descargar', { exact: true })).toBeVisible()
  await expect(panel.locator('html')).toHaveAttribute('lang', 'es')
  await expect(panel.getByRole('combobox', { name: 'Idioma' })).toHaveText('Español')
  // The browser still speaks English.
  await pick(panel, 'Idioma', 'Automático (inglés)')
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

test('the logo changes shape when the settings open, and sleeps where it is off', async ({ page, context, browserWithExtension: { worker, server } }) => {
  await page.goto(server.page('text'))
  const panel = await popup(context, worker, page)
  const logo = panel.locator('.logo')
  /** How far the ear reaches above its half of the face, and how far it is from the side where that half begins. */
  const ear = () =>
    logo.locator('.ear').evaluate((el) => {
      const [half, ear] = [el.previousElementSibling!, el].map((part) => part.getBoundingClientRect())
      return { above: half!.top - ear!.top, away: Math.abs(ear!.left - half!.left) }
    })
  await expect(logo).toHaveClass(/awake/)
  await expect.poll(async () => (await ear()).above).toBeGreaterThan(2)
  await expect.poll(() => logo.evaluate((el) => el.getAnimations({ subtree: true }).length)).toBe(0)
  await logo.evaluate((el) => {
    Object.assign(globalThis, { changes: 0 })
    el.addEventListener('transitionrun', () => (globalThis as any).changes++)
  })
  const changes = () => panel.evaluate(() => (globalThis as any).changes as number)
  // Another setting draws everything again, but it is not another opening.
  await pick(panel, 'Format when downloading', 'WebP')
  await expect(panel.getByRole('slider', { name: 'Quality when downloading' })).toBeVisible()
  expect(await changes()).toBe(0)
  await panel.getByRole('switch').click()
  await expect(logo).not.toHaveClass(/awake/)
  await expect.poll(async () => (await ear()).above).toBeLessThan(0)
  // Hidden in the face, not at its edge, so it grows out of it.
  expect((await ear()).away).toBeLessThan(0.1)
  expect(await changes()).toBeGreaterThan(0)
})

test('without animations the logo is simply there', async ({ page, context, browserWithExtension: { worker, server } }) => {
  await page.goto(server.page('text'))
  const panel = await popup(context, worker, page)
  await panel.emulateMedia({ reducedMotion: 'reduce' })
  await panel.reload()
  await expect(panel.locator('.logo')).toHaveClass(/awake/)
  expect(await panel.locator('.logo').evaluate((el) => el.getAnimations({ subtree: true }).length)).toBe(0)
})

test('the icon is the logo', async ({ context, browserWithExtension: { worker } }) => {
  const panel = await popup(context, worker)
  const pixel = (path: string, x: number, y: number) =>
    panel.evaluate(
      async ([path, x, y]) => {
        const bitmap = await createImageBitmap(await (await fetch(path)).blob())
        const g = new OffscreenCanvas(bitmap.width, bitmap.height).getContext('2d')!
        g.drawImage(bitmap, 0, 0)
        return [...g.getImageData(x, y, 1, 1).data]
      },
      [path, x, y] as const,
    )
  for (const size of [16, 32, 48]) {
    expect(await pixel(`icons/${size}.png`, size / 2, 1), `${size}`).toEqual([255, 158, 27, 255])
    expect(await pixel(`icons/${size}.png`, Math.round(size * 0.2), Math.round(size * 0.72)), `${size}`).not.toEqual([255, 158, 27, 255])
  }
  // The opening falls on whole pixels: between two it would look like dirt.
  for (const x of [7, 8]) expect(await pixel('icons/16.png', x, 9)).toEqual([255, 158, 27, 255])
  // The store asks for this one with room around it.
  expect(await pixel('icons/128.png', 64, 14)).toEqual([0, 0, 0, 0])
  expect(await pixel('icons/128.png', 64, 18)).toEqual([255, 158, 27, 255])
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
  const format = panel.getByRole('combobox', { name: 'Format when downloading' })
  const list = panel.getByRole('listbox')
  const active = () => format.evaluate((el) => document.getElementById(el.getAttribute('aria-activedescendant') ?? '')?.textContent)
  await format.focus()
  await panel.keyboard.press('ArrowDown')
  await expect(list).toBeVisible()
  await expect(format).toHaveAttribute('aria-expanded', 'true')
  await expect.poll(active).toBe('PNG')
  await panel.keyboard.press('ArrowDown')
  await expect.poll(active).toBe('JPG')
  await panel.keyboard.press('Enter')
  await expect(list).toBeHidden()
  await expect.poll(async () => (await stored(worker)).save?.fmt).toBe('JPG')
  await expect(format).toHaveText('JPG')
  await expect(format).toBeFocused()

  // A letter goes to its format, and Escape leaves everything as it was.
  await panel.keyboard.press('Space')
  await panel.keyboard.press('t')
  await expect.poll(active).toBe('TIFF')
  await panel.keyboard.press('End')
  await expect.poll(active).toBe('ICO')
  await panel.keyboard.press('Escape')
  await expect(list).toBeHidden()
  await expect(format).toHaveText('JPG')
  await panel.keyboard.press('Space')
  await panel.keyboard.press('w')
  await panel.keyboard.press('Space')
  await expect.poll(async () => (await stored(worker)).save?.fmt).toBe('WebP')
  await expect(list).toBeHidden()
})

test('the popup is in Spanish in a browser in Spanish', async () => {
  const { context, worker, close } = await launch('es-ES')
  try {
    const panel = await popup(context, worker)
    await expect(panel.getByText('Al copiar', { exact: true })).toBeVisible()
    await expect(panel.getByRole('combobox', { name: 'Idioma' })).toHaveText('Automático (español)')
  } finally {
    await close()
  }
})
