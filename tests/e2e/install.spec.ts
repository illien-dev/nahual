import { expect, test } from './fixtures.ts'

test('the install page explains what the browser asks and lets the person try again', async ({ page, browserWithExtension: { worker } }) => {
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
  await page.goto(new URL('install.html', worker.url()).href)
  const open = page.getByRole('button', { name: 'Open installer' })
  await expect(page.getByText('Downloading', { exact: true })).toBeVisible()
  await expect(open).toBeDisabled()
  await set({ danger: 'file' })
  await expect(page.getByText('Your browser is asking whether to keep this file. Choose Keep.')).toBeVisible()
  await expect(open).toBeDisabled()
  await set({ state: 'interrupted' })
  await expect(page.getByText('Couldn’t download')).toBeVisible()
  await page.getByRole('button', { name: 'Try again' }).click()
  await expect(page.getByText('Downloading', { exact: true })).toBeVisible()
  await set({ state: 'complete', danger: 'accepted' })
  await expect(page.getByText('Downloaded', { exact: true })).toBeVisible()
  // The file was deleted: it is downloaded again.
  await open.click()
  await expect(page.getByText('Downloading', { exact: true })).toBeVisible()
  expect(await page.evaluate(() => (globalThis as any).fake.starts)).toBe(3)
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
