import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { type BrowserContext, chromium, expect, type Page, test as base, type Worker } from '@playwright/test'
import type { Reply, Request } from '../../extension/src/shared/messages.ts'
import { startServer } from './server.ts'

export type Browser = { context: BrowserContext; worker: Worker; server: Awaited<ReturnType<typeof startServer>>; profile: string; downloads: string }

/** Only built on Windows. */
export const SETUP = resolve('dist/nahual-setup.exe')
/** The installer comes from the build instead of the release: no test leaves this computer. Not for the whole browser, or its private windows would fail. */
export const serveSetup = (page: Page) => page.route('https://github.com/**', (route) => route.fulfill({ path: SETUP }))

/** Without `helper`, the extension does not find it even if the person has it installed. */
export async function launch(locale = 'en-US', helper = false, options: Parameters<typeof chromium.launchPersistentContext>[1] = {}): Promise<Browser & { close(): Promise<void> }> {
  const profile = mkdtempSync(join(tmpdir(), 'nahual-e2e-'))
  const downloads = join(profile, 'downloads')
  const extension = join(profile, 'extension')
  cpSync(resolve('dist/extension'), extension, { recursive: true })
  if (!helper) {
    const script = join(extension, 'worker.js')
    writeFileSync(script, readFileSync(script, 'utf8').replaceAll('nahual.helper', 'nahual.absent'))
  }
  mkdirSync(join(profile, 'Default'))
  writeFileSync(join(profile, 'Default', 'Preferences'), JSON.stringify({ download: { default_directory: downloads, prompt_for_download: false } }))
  const server = await startServer()
  const context = await chromium.launchPersistentContext(profile, {
    executablePath: process.env.NAHUAL_BROWSER,
    channel: process.env.NAHUAL_BROWSER ? undefined : 'chromium',
    headless: !process.env.NAHUAL_WINDOW,
    locale,
    // The helper keeps its files where this says.
    env: { ...process.env, LOCALAPPDATA: profile } as Record<string, string>,
    viewport: { width: 1000, height: 800 },
    args: [`--disable-extensions-except=${extension}`, `--load-extension=${extension}`, `--lang=${locale}`, '--host-resolver-rules=MAP *.test 127.0.0.1, MAP github.com ~NOTFOUND'],
    ...options,
  })
  const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker', { timeout: 5_000 }))
  // A page opened before this gets its script late, maybe after the only time a test moves the pointer.
  await expect.poll(() => worker.evaluate(async () => (await chrome.scripting.getRegisteredContentScripts()).length)).toBe(1)
  // The automation protocol would ignore the name the extension chooses.
  const session = await context.newCDPSession(context.pages()[0]!)
  await session.send('Browser.setDownloadBehavior', { behavior: 'default' })
  await context.grantPermissions(['clipboard-read', 'clipboard-write'])
  const close = async () => {
    await context.close()
    await server.close()
    rmSync(profile, { recursive: true, force: true, maxRetries: 5 })
  }
  return { context, worker, server, profile, downloads, close }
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

export { expect }

/** Sends a message to the service worker from the page, as the content script does. */
export async function ask(worker: Worker, page: Page, request: Request): Promise<Reply> {
  return worker.evaluate(
    async ([url, request]) => {
      const tab = (await chrome.tabs.query({})).find((t) => t.url === url)
      const [frame] = await chrome.scripting.executeScript({
        target: { tabId: tab!.id! },
        func: (request) => chrome.runtime.sendMessage(request),
        args: [request],
      })
      return frame!.result as Reply
    },
    [page.url(), request] as const,
  )
}

/** The image on the clipboard: its types, size, first pixel and number of colors. */
export async function clipboard(page: Page) {
  await page.bringToFront()
  const { types, svg, png } = await page.evaluate(async () => {
    const [item] = await navigator.clipboard.read()
    const types = [...item!.types]
    const get = async (type: string) => (types.includes(type) ? item!.getType(type) : undefined)
    return { types, svg: await (await get('image/svg+xml'))?.text(), png: ((await (await get('image/png'))?.bytes()) as any)?.toBase64() as string | undefined }
  })
  if (svg) return { types, svg }
  if (!png) return { types }
  // Not in the page: Brave changes a little the pixels that web pages read.
  const image = await page.context().serviceWorkers()[0]!.evaluate(async (png) => {
    const bitmap = await createImageBitmap(new Blob([(Uint8Array as any).fromBase64(png)], { type: 'image/png' }))
    const g = new OffscreenCanvas(bitmap.width, bitmap.height).getContext('2d')!
    g.drawImage(bitmap, 0, 0)
    const { data } = g.getImageData(0, 0, bitmap.width, bitmap.height)
    return { w: bitmap.width, h: bitmap.height, first: [...data.slice(0, 4)], colors: new Set(new Uint32Array(data.buffer)).size }
  }, png)
  return { types, ...image }
}

/** Waits for the next finished download and gives its name and bytes. */
export async function download(downloads: string, name: string): Promise<Buffer> {
  const path = join(downloads, name)
  await expect.poll(() => existsSync(path), { message: `${name} downloaded` }).toBe(true)
  await expect.poll(() => statSync(path).size).toBeGreaterThan(0)
  return readFileSync(path)
}

type Control = { name: string; pressed: string | null; disabled: boolean; x: number; y: number; w: number; h: number }
type Snapshot = { chip: string; status: string; panel: string; tip: string; logo: 'awake' | 'asleep' | ''; controls: Control[]; bar: { left: number; top: number; right: number; bottom: number } }

/** Reads and uses the button the way a person does. Its shadow root is closed, so only the extension can look inside. */
export class Ui {
  readonly #worker: Worker
  readonly #page: Page
  constructor(worker: Worker, page: Page) {
    this.#worker = worker
    this.#page = page
  }

  async snapshot(): Promise<Snapshot | null> {
    return this.#worker.evaluate(async (url) => {
      const tab = (await chrome.tabs.query({})).find((t) => t.url === url)
      const read = () => {
        const host = document.querySelector('nahual-ui')
        const root = host && chrome.dom.openOrClosedShadowRoot(host as HTMLElement)
        const bar = root?.querySelector<HTMLElement>('.bar')
        if (!root || !bar?.checkVisibility()) return null
        // Frames of the same site can tell where they are.
        let [dx, dy] = [0, 0]
        if (window.frameElement) ({ left: dx, top: dy } = window.frameElement.getBoundingClientRect())
        const text = (selector: string) => {
          const el = root.querySelector<HTMLElement>(selector)
          return el?.checkVisibility() ? el.innerText.replace(/\s+/g, ' ').trim() : ''
        }
        const controls = [...root.querySelectorAll<HTMLButtonElement>('button, [role=slider]')]
          .filter((el) => el.checkVisibility())
          .map((el) => {
            const r = el.getBoundingClientRect()
            const name = el.getAttribute('aria-label') ?? (el.textContent || el.closest('label')?.textContent) ?? ''
            return { name: name.trim(), pressed: el.ariaPressed, disabled: el.disabled, x: dx + r.left + r.width / 2, y: dy + r.top + r.height / 2, w: r.width, h: r.height }
          })
        const under = root.querySelector('.pill button:hover')
        const style = under && getComputedStyle(under, '::after')
        const tip = style?.opacity === '1' ? style.content.slice(1, -1) : ''
        const mark = root.querySelector('.logo')
        const logo = mark ? (mark.matches('.awake') ? 'awake' : 'asleep') : ''
        const { left, top, right, bottom } = bar.getBoundingClientRect()
        return { chip: text('.chip'), status: text('[role=status], [role=alert]'), panel: text('.panel'), tip, logo, controls, bar: { left, top, right, bottom } }
      }
      const frames = await chrome.scripting.executeScript({ target: { tabId: tab!.id!, allFrames: true }, func: read })
      return (frames.map((f) => f.result).find(Boolean) ?? null) as Snapshot | null
    }, this.#page.url())
  }

  async names(): Promise<string[]> {
    return (await this.snapshot())?.controls.map((c) => c.name) ?? []
  }

  /** Waits for the button to appear over the element. */
  async hover(selector: string, position?: { x: number; y: number }) {
    await this.#page.mouse.move(990, 790)
    await this.expectGone()
    const box = (await this.#page.locator(selector).boundingBox())!
    await this.#page.mouse.move(box.x + (position?.x ?? box.width / 2), box.y + (position?.y ?? box.height / 2), { steps: 3 })
  }

  async control(name: string | RegExp): Promise<Control> {
    let found: Control | undefined
    await expect
      .poll(async () => (found = (await this.snapshot())?.controls.find((c) => (typeof name === 'string' ? c.name === name : name.test(c.name)))), { message: `control ${name}` })
      .toBeTruthy()
    return found!
  }

  async click(name: string | RegExp) {
    const { x, y } = await this.control(name)
    await this.#page.mouse.click(x, y)
  }

  async expect(part: Partial<Record<'chip' | 'status' | 'panel' | 'tip' | 'logo', string | RegExp>>) {
    for (const [key, value] of Object.entries(part))
      await expect.poll(async () => (await this.snapshot())?.[key as 'chip'] ?? null, { message: key }).toEqual(typeof value === 'string' ? value : expect.stringMatching(value))
  }

  async expectGone() {
    await expect.poll(() => this.snapshot()).toBeNull()
  }
}

/** Chooses from one of the lists of the pages. */
export async function pick(page: Page, list: string, option: string) {
  await page.getByRole('combobox', { name: list }).click()
  await page.getByRole('option', { name: option, exact: true }).click()
}

/** Puts the settings back between tests of the same browser. */
export const settings = (worker: Worker, shared: object = {}, local: object = {}) =>
  worker.evaluate(
    async ([shared, local]) => {
      await Promise.all([chrome.storage.sync.clear(), chrome.storage.local.clear()])
      await Promise.all([chrome.storage.sync.set(shared), chrome.storage.local.set(local)])
    },
    [shared, local] as const,
  )
