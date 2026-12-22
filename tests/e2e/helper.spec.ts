/** The extension with the real helper, installed in the folder of the test. Windows only, and never with the clipboard of the person. */
import { execFileSync, spawnSync } from 'node:child_process'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { basename, join, resolve } from 'node:path'
import type { Worker } from '@playwright/test'
import { ask, pick, type Browser, download, expect, launch, settings, test as base, Ui } from './fixtures.ts'
import { fixture } from './server.ts'

const KEY = String.raw`HKCU\Software\Google\Chrome\NativeMessagingHosts\nahual.helper`
const installed = () => spawnSync('reg', ['query', KEY]).status === 0

const test = base.extend<{}, { browserWithExtension: Browser }>({
  browserWithExtension: [
    async ({}, use) => {
      const browser = await launch('en-US', true)
      await use(browser)
      setup(browser, '--uninstall')
      await browser.close()
    },
    { scope: 'worker' },
  ],
})

test.describe.configure({ mode: 'serial' })
test.skip(process.platform !== 'win32', 'the helper only exists for Windows')
test.skip(!process.env.NAHUAL_ISOLATED, 'it would use your clipboard: run it with npm run e2e')
let mine = false
test.beforeAll(() => {
  mine = !installed()
})
test.beforeEach(() => test.skip(!mine, 'the helper is installed on this computer'))

const setup = ({ profile }: Browser, ...args: string[]) =>
  execFileSync(resolve('dist/extension/nahual-setup.exe'), [...args, '--silent'], { env: { ...process.env, LOCALAPPDATA: profile, TEMP: profile } })

const stored = (worker: Worker) => worker.evaluate(async () => ({ ...(await chrome.storage.sync.get()), ...(await chrome.storage.local.get()) }) as Record<string, any>)

/** The files on the clipboard, as any other program sees them. */
const pasted = () =>
  execFileSync('powershell', ['-NoProfile', '-Command', '[Console]::OutputEncoding = [Text.Encoding]::UTF8; (Get-Clipboard -Format FileDropList).FullName'], { encoding: 'utf8' })
    .split(/\r?\n/)
    .filter(Boolean)

const ORIGINAL = { fmt: 'Original', q: 85, png: 0 } as const

test('the page downloads the installer and changes by itself when it has been installed', async ({ context, browserWithExtension: browser }) => {
  const { worker, downloads } = browser
  const page = await context.newPage()
  await page.addInitScript(() => {
    chrome.downloads.open = (async (id: number) => (document.title = `opened ${id}`)) as never
  })
  await page.goto(new URL('install.html', worker.url()).href)
  await expect(page.getByRole('heading', { name: 'Copy in any format' })).toBeVisible()
  await expect(page.getByText('nahual-setup.exe')).toBeVisible()
  await expect(page.getByText('Downloaded', { exact: true })).toBeVisible()
  expect((await download(downloads, 'nahual-setup.exe')).equals(readFileSync('dist/extension/nahual-setup.exe'))).toBe(true)
  await page.getByRole('button', { name: 'Open installer' }).click()
  await expect(page).toHaveTitle(/opened \d+/)

  await page.reload()
  await expect(page.getByText('Downloaded', { exact: true })).toBeVisible()
  expect(readdirSync(downloads), 'it is not downloaded twice').toEqual(['nahual-setup.exe'])

  execFileSync(join(downloads, 'nahual-setup.exe'), ['--silent'], { env: { ...process.env, LOCALAPPDATA: browser.profile } })
  await expect(page.getByRole('heading', { name: 'All set, the helper is installed' })).toBeVisible()
  expect(await stored(worker)).toMatchObject({ helper: true, copy: { fmt: 'Original' } })
  await expect(page.getByRole('combobox', { name: 'When copying' })).toHaveText('Original format')
  await pick(page, 'When copying', 'JPG')
  await expect.poll(async () => (await stored(worker)).copy.fmt).toBe('JPG')
  const closed = page.waitForEvent('close')
  await page.getByRole('button', { name: 'Close this tab' }).click()
  await closed
})

test('the page goes straight to the end when the helper is there', async ({ page, browserWithExtension: { worker, downloads } }) => {
  await page.goto(new URL('install.html', worker.url()).href)
  await expect(page.getByRole('heading', { name: 'All set, the helper is installed' })).toBeVisible()
  expect(readdirSync(downloads)).toEqual(['nahual-setup.exe'])
  await expect(page.getByRole('combobox', { name: 'When copying' })).toHaveText('JPG')
  // The format the person wanted when they were sent here.
  await page.goto(new URL('install.html?format=AVIF', worker.url()).href)
  await expect(page.getByRole('combobox', { name: 'When copying' })).toHaveText('AVIF')
  expect((await stored(worker)).copy.fmt).toBe('AVIF')
})

test('the button copies the original file', async ({ page, browserWithExtension: { worker, server } }) => {
  await settings(worker, {}, { helper: true, copy: ORIGINAL })
  await page.goto(server.page(`<img id=t src="${server.img('img/photo.webp')}" style="width:640px;height:480px;display:block">`))
  const ui = new Ui(worker, page)
  await ui.hover('#t')
  await expect.poll(() => ui.names()).toEqual(['Copy as WebP', 'Download as PNG', 'More formats and quality'])
  await ui.click('Copy as WebP')
  await ui.expect({ status: 'Copied as WebP' })
  const [path] = pasted()
  expect(basename(path!)).toBe('photo.webp')
  expect(readFileSync(path!).equals(fixture('photo.webp'))).toBe(true)
})

test('other formats, drawings and large files arrive whole', async ({ page, browserWithExtension: { worker, server } }) => {
  await page.goto(server.page('files'))
  const copy = (file: string, fmt: 'TIFF' | 'BMP' | 'Original', name: string, view: [number, number]) =>
    ask(worker, page, { op: 'copy', url: server.img(`img/${file}`), name: `https://a.example/${name}`, choice: { ...ORIGINAL, fmt }, picked: false, view })
  expect(await copy('photo.png', 'TIFF', 'lago común 🌊', [640, 480])).toMatchObject({ ok: true, fmt: 'TIFF' })
  const [tiff] = pasted()
  expect(basename(tiff!)).toBe('lago común 🌊.tif')
  expect(readFileSync(tiff!).subarray(0, 4).toString('latin1')).toBe('II*\0')
  expect(await copy('drawing.svg', 'Original', 'drawing', [100, 100])).toMatchObject({ ok: true, fmt: 'SVG' })
  expect(readFileSync(pasted()[0]!).equals(fixture('drawing.svg'))).toBe(true)
  // More than one message.
  expect(await copy('drawing.svg', 'BMP', 'big', [2000, 2000])).toMatchObject({ ok: true, fmt: 'BMP' })
  expect(readFileSync(pasted()[0]!).length).toBeGreaterThan(3 << 20)
})

test('without the helper the error is shown and PNG is the format again', async ({ page, browserWithExtension: browser }) => {
  const { worker, server } = browser
  await settings(worker, {}, { helper: true, copy: ORIGINAL })
  await page.goto(server.page(`<img id=t src="${server.img('img/photo.webp')}" style="width:640px;height:480px;display:block">`))
  const ui = new Ui(worker, page)
  await ui.hover('#t')
  await ui.control('Copy as WebP')
  setup(browser, '--uninstall')
  expect(installed()).toBe(false)
  await ui.click('Copy as WebP')
  await ui.expect({ status: /The helper isn’t responding/ })
  await expect.poll(() => stored(worker)).toMatchObject({ helper: false, copy: { fmt: 'PNG' } })
  await ui.hover('#t')
  await ui.control('Copy as PNG')
  expect(existsSync(join(browser.profile, 'Nahual'))).toBe(false)
})
