import type { Choice } from '../../extension/src/shared/formats.ts'
import type { Request } from '../../extension/src/shared/messages.ts'
import { ask, clipboard, download, expect, test } from './fixtures.ts'
import { fixture } from './server.ts'

const PNG: Choice = { fmt: 'PNG', q: 85, png: 0 }
const ORIGINAL: Choice = { fmt: 'Original', q: 85, png: 0 }
const act = (op: 'copy' | 'save' | 'size', url: string, choice: Choice = PNG): Request => ({ op, url, name: url, choice, picked: false, view: [240, 180] })

test('the original format and weight come from the file', async ({ page, browserWithExtension: { worker, server } }) => {
  await page.goto(server.page('head'))
  const head = (path: string) => ask(worker, page, { op: 'head', url: server.img(path) })
  expect(await head('as/photo.webp/picture.jpg')).toEqual({ ok: true, fmt: 'WebP', bytes: fixture('photo.webp').length })
  expect(await head('img/drawing.svg')).toEqual({ ok: true, fmt: 'SVG', bytes: fixture('drawing.svg').length })
  expect(await head('plain/photo.jpg')).toEqual({ ok: true, fmt: 'JPG', bytes: fixture('photo.jpg').length })
  expect(await head('endless/photo.jpg')).toEqual({ ok: true, fmt: 'JPG' })
  expect(await head('negotiated')).toMatchObject({ fmt: 'WebP' })
  expect(await head('login.png')).toEqual({ ok: false, error: 'type' })
  expect(await head('missing.png')).toEqual({ ok: false, error: 'fetch' })
})

test('only the first bytes are requested to know the format', async ({ page, browserWithExtension: { worker, server } }) => {
  await page.goto(server.page('range'))
  await ask(worker, page, { op: 'head', url: server.img('img/photo.jpg?range') })
  expect(server.log.at(-1)).toMatchObject({ url: '/img/photo.jpg?range', headers: { range: 'bytes=0-4095' } })
})

test('an image from another site is copied as PNG', { tag: '@clipboard' }, async ({ page, browserWithExtension: { worker, server } }) => {
  await page.goto(server.page('copy'))
  expect(await ask(worker, page, act('copy', server.img('img/photo.webp')))).toEqual({ ok: true, fmt: 'PNG' })
  expect(await clipboard(page)).toMatchObject({ types: ['image/png'], w: 640, h: 480 })
})

test('an original PNG is copied without starting the engine', { tag: '@clipboard' }, async ({ page, browserWithExtension: { worker, server } }) => {
  await page.goto(server.page('png'))
  await worker.evaluate(async () => (await chrome.offscreen.hasDocument()) && chrome.offscreen.closeDocument())
  for (const choice of [PNG, ORIGINAL]) {
    expect(await ask(worker, page, act('copy', server.img('img/photo.png'), choice))).toEqual({ ok: true, fmt: 'PNG' })
    expect(await clipboard(page)).toMatchObject({ w: 320, h: 240 })
  }
  expect(await worker.evaluate(() => chrome.offscreen.hasDocument())).toBe(false)
})

test('fewer colors also apply when copying', { tag: '@clipboard' }, async ({ page, browserWithExtension: { worker, server } }) => {
  await page.goto(server.page('colors'))
  expect(await ask(worker, page, act('copy', server.img('img/photo.png'), { ...PNG, png: 2 }))).toEqual({ ok: true, fmt: 'PNG' })
  const { colors } = (await clipboard(page)) as { colors: number }
  expect(colors).toBeLessThanOrEqual(64)
})

test('the original is saved byte for byte', async ({ page, browserWithExtension: { worker, server, downloads } }) => {
  await page.goto(server.page('save'))
  expect(await ask(worker, page, act('save', server.img('as/photo.webp/lake.jpg'), ORIGINAL))).toEqual({ ok: true, fmt: 'WebP' })
  expect(await download(downloads, 'lake.webp')).toEqual(fixture('photo.webp'))
})

test('the size shown is the size of the file saved', async ({ page, browserWithExtension: { worker, server, downloads } }) => {
  await page.goto(server.page('size'))
  const request = (op: 'size' | 'save') => act(op, server.img('as/photo.jpg/exact.jpg'), { fmt: 'AVIF', q: 60, png: 0 })
  const size = await ask(worker, page, request('size'))
  await ask(worker, page, request('save'))
  expect(size).toEqual({ ok: true, fmt: 'AVIF', bytes: (await download(downloads, 'exact.avif')).length })
})

test('several downloads at once all arrive', async ({ page, browserWithExtension: { worker, server, downloads } }) => {
  await page.goto(server.page('many'))
  const names = ['a', 'b', 'c']
  const replies = await Promise.all(names.map((n) => ask(worker, page, act('save', server.img(`as/photo.jpg/many-${n}.jpg`), { fmt: 'TIFF', q: 85, png: 0 }))))
  expect(replies).toEqual(names.map(() => ({ ok: true, fmt: 'TIFF' })))
  for (const n of names) expect((await download(downloads, `many-${n}.tif`)).subarray(0, 2).toString()).toBe('II')
})

test('nothing is lost while the engine starts', async ({ page, browserWithExtension: { worker, server } }) => {
  await page.goto(server.page('starting'))
  for (const wait of [0, 2, 5, 10, 15, 20, 30, 45]) {
    await worker.evaluate(() => chrome.offscreen.closeDocument().catch(() => {}))
    const save = (n: number) => ask(worker, page, act('save', server.img(`as/photo.jpg/start-${wait}-${n}.jpg`), { fmt: 'BMP', q: 85, png: 0 }))
    const first = save(1)
    await page.waitForTimeout(wait)
    expect(await Promise.all([first, save(2)]), `${wait} ms later`).toEqual([1, 2].map(() => ({ ok: true, fmt: 'BMP' })))
  }
})

test('awkward names are accepted by the browser', async ({ page, browserWithExtension: { worker, server, downloads } }) => {
  await page.goto(server.page('names'))
  for (const [address, name] of [
    ['CON.png', 'image.jpg'],
    [`${'x'.repeat(300)}.png`, `${'x'.repeat(116)}.jpg`],
    ['100%25%20ma%C3%B1ana%3F.png', '100_ mañana.jpg'],
    ['~$draft%F0%9F%8C%8A.png', '_$draft🌊.jpg'],
    ['zero%E2%80%8B%C2%ADwidth%E2%80%8F.png', 'zerowidth.jpg'],
    ['fam%F0%9F%91%A9%E2%80%8D%F0%9F%91%A7.png', 'fam👩👧.jpg'],
    ['control%C2%85%EF%B7%90.png', 'control.jpg'],
    ['clock$.png', 'image (1).jpg'],
  ]) {
    expect(await ask(worker, page, act('save', server.img(`as/photo.jpg/${address}`), ORIGINAL))).toMatchObject({ ok: true })
    expect(await download(downloads, name!)).toEqual(fixture('photo.jpg'))
  }
})

test('a site that checks where the image is shown gives it', { tag: '@clipboard' }, async ({ page, browserWithExtension: { worker, server } }) => {
  await page.goto(server.page('referer'))
  // The browser also asks for the icon of the page, at any moment.
  const last = () => server.log.findLast((r) => r.url.includes('protected'))!.headers.referer
  expect(await ask(worker, page, { op: 'head', url: server.img('protected/photo.jpg') })).toMatchObject({ fmt: 'JPG' })
  expect(last(), 'another site only learns the origin').toBe(`http://localhost:${server.port}/`)
  expect(await ask(worker, page, act('copy', server.img('protected/photo.jpg')))).toMatchObject({ ok: true })
  expect(last()).toBe(`http://localhost:${server.port}/`)
  expect(await ask(worker, page, { op: 'head', url: server.img('protected/photo.jpg').replace('127.0.0.1', 'localhost') })).toMatchObject({ fmt: 'JPG' })
  expect(last(), 'the same site gets the whole address').toBe(page.url())
  expect(await worker.evaluate(() => chrome.declarativeNetRequest.getSessionRules())).toEqual([])
})

test('a page that is not an image is never saved', async ({ page, browserWithExtension: { worker, server } }) => {
  await page.goto(server.page('login'))
  for (const op of ['copy', 'save', 'size'] as const) expect(await ask(worker, page, act(op, server.img('login.png')))).toEqual({ ok: false, error: 'type' })
})

test('an SVG is handed to the page when there is no helper', { tag: '@clipboard' }, async ({ page, browserWithExtension: { worker, server } }) => {
  await page.goto(server.page('svg'))
  expect(await ask(worker, page, act('copy', server.img('img/drawing.svg'), ORIGINAL))).toEqual({ ok: true, fmt: 'SVG', svg: fixture('drawing.svg').toString() })
})

test('without the helper another format is an error, never a PNG, and the default goes back to PNG', { tag: '@clipboard' }, async ({ page, browserWithExtension: { worker, server } }) => {
  await page.goto(server.page('helper'))
  await worker.evaluate(() => chrome.storage.local.set({ helper: true, copy: { fmt: 'Original', q: 85, png: 0 } }))
  expect(await ask(worker, page, act('copy', server.img('img/photo.webp'), ORIGINAL))).toEqual({ ok: false, error: 'helper' })
  expect(await worker.evaluate(() => chrome.storage.local.get())).toEqual({ helper: false, copy: PNG })
  expect(await ask(worker, page, { op: 'helper' })).toEqual({ ok: true, helper: false })
})

test('a blocked image opens in another tab', async ({ page, context, browserWithExtension: { worker, server } }) => {
  await page.goto(server.page('open'))
  const opened = context.waitForEvent('page')
  await ask(worker, page, { op: 'open', url: server.img('img/photo.jpg') })
  const tab = await opened
  await tab.waitForURL(server.img('img/photo.jpg'))
  await tab.close()
  expect(await ask(worker, page, { op: 'open', url: 'javascript:alert(1)' })).toMatchObject({ ok: false })
})

test('a site turned off gets no script', async ({ browserWithExtension: { worker } }) => {
  const registered = () => worker.evaluate(() => chrome.scripting.getRegisteredContentScripts())
  await expect.poll(registered).toMatchObject([{ js: ['content.js'], matches: ['<all_urls>'], allFrames: true, matchOriginAsFallback: true }])
  await worker.evaluate(() => chrome.storage.sync.set({ off: ['example.com'] }))
  await expect.poll(registered).toMatchObject([{ excludeMatches: ['*://example.com/*'] }])
  await worker.evaluate(() => chrome.storage.sync.set({ off: [] }))
  await expect.poll(async () => (await registered())[0]?.excludeMatches ?? []).toEqual([])
})

test('an image cut short is used as far as it can be seen', { tag: '@clipboard' }, async ({ page, browserWithExtension: { worker, server, downloads } }) => {
  await page.goto(server.page('cut'))
  expect(await ask(worker, page, act('save', server.img('cut/photo.png')))).toEqual({ ok: true, fmt: 'PNG' })
  const saved = await download(downloads, 'photo.png')
  expect(saved.subarray(-8, -4).toString('latin1'), 'the new file is complete').toBe('IEND')
  await page.bringToFront()
  await page.evaluate(() => navigator.clipboard.writeText('from before'))
  expect(await ask(worker, page, act('copy', server.img('cut/photo.png')))).toEqual({ ok: true, fmt: 'PNG' })
  expect(await clipboard(page)).toMatchObject({ w: 320, h: 240 })
  expect(await ask(worker, page, act('size', server.img('cut/photo.jpg'), { ...PNG, fmt: 'WebP' }))).toMatchObject({ ok: true, fmt: 'WebP' })
})

test('a download that is cancelled is not announced as done', async ({ page, context, browserWithExtension: { worker, server } }) => {
  await page.goto(server.page('cancelled'))
  const session = await context.newCDPSession(page)
  await session.send('Browser.setDownloadBehavior', { behavior: 'deny' })
  try {
    expect(await ask(worker, page, act('save', server.img('img/photo.jpg'), ORIGINAL))).toEqual({ ok: false, error: 'stopped' })
  } finally {
    await session.send('Browser.setDownloadBehavior', { behavior: 'default' })
  }
})
