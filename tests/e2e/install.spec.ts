import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { download, expect, serveSetup, SETUP, test } from './fixtures.ts'

test('the installer comes from the release of this version, once', async ({ page, browserWithExtension: { worker, downloads } }) => {
  test.skip(!existsSync(SETUP), 'the installer is only built on Windows')
  const asked: string[] = []
  page.on('request', (request) => request.url().startsWith('https:') && asked.push(request.url()))
  await serveSetup(page)
  await page.goto(new URL('install.html', worker.url()).href)
  await expect(page.getByText('Downloaded', { exact: true })).toBeVisible()
  expect((await download(downloads, 'nahual-setup.exe')).equals(readFileSync(SETUP))).toBe(true)
  const { version } = JSON.parse(readFileSync('package.json', 'utf8'))
  expect(asked).toEqual([`https://github.com/illien-dev/nahual/releases/download/v${version}/nahual-setup.exe`])
  await page.reload()
  await expect(page.getByText('Downloaded', { exact: true })).toBeVisible()
  expect(asked).toHaveLength(1)
  expect(readdirSync(downloads)).toEqual(['nahual-setup.exe'])
})

test('a file that is not the installer of this version is never saved', async ({ page, browserWithExtension: { worker } }) => {
  await page.route('https://github.com/**', (route) => route.fulfill({ body: 'MZ another program' }))
  await page.addInitScript(() => {
    chrome.downloads.search = (async () => []) as never
    chrome.downloads.download = (async () => (document.title = 'saved')) as never
  })
  await page.goto(new URL('install.html', worker.url()).href)
  await expect(page.getByText('Couldn’t download')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Try again' })).toBeEnabled()
  await expect(page).not.toHaveTitle('saved')
})

test('the install page explains what the browser asks and lets the person try again', async ({ page, browserWithExtension: { worker } }) => {
  test.skip(!existsSync(SETUP), 'the installer is only built on Windows')
  await serveSetup(page)
  await page.addInitScript(() => {
    const item = { id: 7, state: 'in_progress', danger: 'safe' }
    let changed: (change: { id: number }) => void
    const fake = { starts: 0, set: (change: Partial<typeof item>) => (Object.assign(item, change), changed({ id: 7 })) }
    Object.assign(globalThis, { fake })
    chrome.downloads.search = (async (query: { id?: number }) => (query.id === 7 ? [item] : [])) as never
    chrome.downloads.download = (async () => (fake.starts++, Object.assign(item, { state: 'in_progress', danger: 'safe' }), 7)) as never
    chrome.downloads.open = (async () => Promise.reject(new Error('gone'))) as never
    chrome.downloads.onChanged.addListener = ((listener: typeof changed) => (changed = listener)) as never
  })
  const set = (change: object) => page.evaluate((change) => (globalThis as any).fake.set(change), change)
  const starts = (times: number) => expect.poll(() => page.evaluate(() => (globalThis as any).fake.starts)).toBe(times)
  await page.goto(new URL('install.html', worker.url()).href)
  const open = page.getByRole('button', { name: 'Open installer' })
  await expect(page.getByText('Downloading', { exact: true })).toBeVisible()
  await expect(open).toBeDisabled()
  await starts(1)
  await set({ danger: 'file' })
  await expect(page.getByText('Your browser is asking whether to keep this file. Choose Keep.')).toBeVisible()
  await expect(open).toBeDisabled()
  await set({ state: 'interrupted' })
  await expect(page.getByText('Couldn’t download')).toBeVisible()
  await page.getByRole('button', { name: 'Try again' }).click()
  await expect(page.getByText('Downloading', { exact: true })).toBeVisible()
  await starts(2)
  await set({ state: 'complete', danger: 'accepted' })
  await expect(page.getByText('Downloaded', { exact: true })).toBeVisible()
  // The file was deleted: it is downloaded again.
  await open.click()
  await expect(page.getByText('Downloading', { exact: true })).toBeVisible()
  await starts(3)
})

test('the logo wakes up when the helper answers', async ({ page, browserWithExtension: { worker } }) => {
  await page.addInitScript(() => {
    chrome.runtime.sendMessage = (async () => ({ ok: true, helper: (globalThis as any).helper })) as never
    chrome.downloads.search = chrome.downloads.download = (async () => []) as never
  })
  await page.goto(new URL('install.html', worker.url()).href)
  const logo = page.locator('.logo')
  await expect(page.getByRole('heading')).toHaveText('Copy in any format')
  await expect(logo).toBeVisible()
  await expect(logo).not.toHaveClass(/awake/)
  await page.evaluate(() => Object.assign(globalThis, { helper: true }))
  await expect(page.getByRole('heading')).not.toHaveText('Copy in any format')
  await expect(logo).toHaveClass(/awake/)
})
