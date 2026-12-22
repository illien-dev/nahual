import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { type BrowserContext, chromium, test as base, type Worker } from '@playwright/test'
import { startServer } from './server.ts'

type Browser = { context: BrowserContext; worker: Worker; server: Awaited<ReturnType<typeof startServer>> }

export async function launch(locale = 'en-US', extension = resolve('dist/extension')): Promise<Browser & { close(): Promise<void> }> {
  const profile = mkdtempSync(join(tmpdir(), 'nahual-e2e-'))
  const server = await startServer()
  const context = await chromium.launchPersistentContext(profile, {
    executablePath: process.env.NAHUAL_BROWSER,
    channel: process.env.NAHUAL_BROWSER ? undefined : 'chromium',
    headless: !process.env.NAHUAL_WINDOW,
    locale,
    viewport: { width: 1000, height: 800 },
    acceptDownloads: true,
    args: [`--disable-extensions-except=${extension}`, `--load-extension=${extension}`, `--lang=${locale}`, '--host-resolver-rules=MAP *.test 127.0.0.1'],
  })
  const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker', { timeout: 5_000 }))
  const close = async () => {
    await context.close()
    await server.close()
    rmSync(profile, { recursive: true, force: true, maxRetries: 5 })
  }
  return { context, worker, server, close }
}

/** One browser per test file and worker process: starting it is the slow part. */
export const test = base.extend<{ context: BrowserContext }, { browserWithExtension: Browser }>({
  browserWithExtension: [
    async ({}, use) => {
      const browser = await launch()
      await use(browser)
      await browser.close()
    },
    { scope: 'worker' },
  ],
  context: async ({ browserWithExtension }, use) => use(browserWithExtension.context),
  page: async ({ context }, use) => {
    const page = await context.newPage()
    await use(page)
    await page.close()
  },
})

export { expect } from '@playwright/test'
