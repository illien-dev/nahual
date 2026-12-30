import type { Worker } from '@playwright/test'
import type { EngineReply, RunRequest } from '../../extension/src/engine/protocol.ts'
import type { Choice, Format } from '../../extension/src/shared/formats.ts'
import { expect, test } from './fixtures.ts'
import { fixture } from './server.ts'

type Result = Omit<EngineReply, 'blob' | 'id'> & { data?: Buffer; ms: number }

/** Talks to the offscreen document the way the service worker does. */
async function run(worker: Worker, url: string, choice: Partial<Choice>, more: Partial<RunRequest> = {}): Promise<Result> {
  const request = { id: crypto.randomUUID(), op: 'run', url, choice: { fmt: 'PNG', q: 85, png: 0, ...choice }, picked: false, copy: false, group: crypto.randomUUID(), view: [240, 180], ...more }
  const { base64, ...reply } = await worker.evaluate(async (request) => {
    const start = performance.now()
    if (!(await chrome.offscreen.hasDocument())) await chrome.offscreen.createDocument({ url: 'engine.html', reasons: ['WORKERS' as never], justification: 'test' })
    const scope = self as unknown as ServiceWorkerGlobalScope
    const answer = new Promise<EngineReply>((resolve) => {
      const listen = ({ data }: ExtendableMessageEvent) => {
        if (data.id !== request.id) return
        scope.removeEventListener('message', listen)
        resolve(data)
      }
      scope.addEventListener('message', listen)
    })
    const [client] = await scope.clients.matchAll({ includeUncontrolled: true })
    client!.postMessage(request)
    const { blob, ...reply } = await answer
    return { ...reply, ms: performance.now() - start, base64: blob && ((await blob.bytes()) as any).toBase64() }
  }, request)
  return { ...reply, data: base64 && Buffer.from(base64, 'base64') }
}

/** Decodes and compares with a reference image. Not in the page: Brave changes a little the pixels that web pages read. */
async function compare(worker: Worker, data: Buffer, type: string, reference?: Buffer) {
  return worker.evaluate(
    async ([data, type, reference]) => {
      const pixels = async (base64: string, type: string) => {
        const bitmap = await createImageBitmap(new Blob([(Uint8Array as any).fromBase64(base64)], { type }), { premultiplyAlpha: 'none' })
        const canvas = new OffscreenCanvas(bitmap.width, bitmap.height)
        const g = canvas.getContext('2d', { colorType: 'float16' } as any) as OffscreenCanvasRenderingContext2D
        g.drawImage(bitmap, 0, 0)
        return g.getImageData(0, 0, bitmap.width, bitmap.height)
      }
      const a = await pixels(data!, type!)
      const out = { w: a.width, h: a.height, first: [...a.data.slice(0, 4)], middle: [...a.data.slice(a.data.length / 2 + a.width * 2, a.data.length / 2 + a.width * 2 + 4)], psnr: 0, worst: 0, alpha: 0 }
      if (!reference) return out
      const b = await pixels(reference, 'image/*')
      let sum = 0
      let n = 0
      for (let i = 0; i < a.data.length; i++) {
        const error = Math.abs(a.data[i]! - b.data[i]!)
        if (i % 4 === 3) out.alpha = Math.max(out.alpha, error)
        else if (b.data[i | 3]) {
          sum += error * error * (b.data[i | 3]! / 255) ** 2
          n++
          out.worst = Math.max(out.worst, error)
        }
      }
      out.psnr = sum ? 10 * Math.log10(65025 / (sum / n)) : Infinity
      return out
    },
    [data.toString('base64'), type, reference?.toString('base64')],
  )
}

const start = async (page: import('@playwright/test').Page, server: { page(html: string): string }) => page.goto(server.page(''))

for (const [fmt, type, psnr] of [
  ['PNG', 'image/png', Infinity],
  ['JPG', 'image/jpeg', 35],
  ['WebP', 'image/webp', 35],
  ['AVIF', 'image/avif', 40],
  ['BMP', 'image/bmp', Infinity],
] as [Format, string, number][])
  test(`${fmt} from a WebP photo`, async ({ page, browserWithExtension: { worker, server } }) => {
    await start(page, server)
    const { data, ...reply } = await run(worker, server.img(fmt === 'WebP' ? 'img/photo.jpg' : 'img/photo.webp'), { fmt })
    expect(reply).toMatchObject({ fmt, original: fmt === 'WebP' ? 'JPG' : 'WebP' })
    const result = await compare(worker, data!, type, fixture(fmt === 'WebP' ? 'photo.jpg' : 'photo.webp'))
    expect(result).toMatchObject({ w: 640, h: 480 })
    expect(result.psnr).toBeGreaterThanOrEqual(psnr)
  })

for (const fmt of ['PNG', 'AVIF', 'WebP'] as Format[])
  test(`${fmt} keeps transparency`, async ({ page, browserWithExtension: { worker, server } }) => {
    await start(page, server)
    const { data } = await run(worker, server.img(fmt === 'WebP' ? 'img/alpha.png' : 'img/alpha.webp'), { fmt })
    const result = await compare(worker, data!, `image/${fmt.toLowerCase()}`, fixture('alpha.png'))
    expect(result.alpha).toBeLessThanOrEqual(fmt === 'AVIF' ? 3 : 0)
    if (fmt === 'PNG') expect(result.worst).toBe(0)
    else expect(result.psnr).toBeGreaterThan(35)
  })

for (const fmt of ['JPG', 'BMP'] as Format[])
  test(`${fmt} puts white under transparency`, async ({ page, browserWithExtension: { worker, server } }) => {
    await start(page, server)
    const { data } = await run(worker, server.img('img/alpha.png'), { fmt })
    const { first } = await compare(worker, data!, fmt === 'JPG' ? 'image/jpeg' : 'image/bmp')
    for (const c of first) expect(c).toBeGreaterThan(250)
  })

test('GIF, TIFF and ICO have the right signature and size', async ({ page, browserWithExtension: { worker, server } }) => {
  await start(page, server)
  const make = async (fmt: Format) => (await run(worker, server.img('img/photo.jpg'), { fmt })).data!
  const gif = await compare(worker, await make('GIF'), 'image/gif')
  expect(gif).toMatchObject({ w: 640, h: 480 })
  expect((await make('TIFF')).subarray(0, 4).toString('latin1')).toBe('II*\0')
  const ico = await compare(worker, await make('ICO'), 'image/x-icon')
  expect(ico).toMatchObject({ w: 256, h: 256 })
  expect(ico.first[3], 'the image keeps its proportions, so the top is empty').toBe(0)
})

test('an image already in the format is delivered byte for byte', async ({ browserWithExtension: { worker, server } }) => {
  for (const file of ['photo.jpg', 'photo.webp', 'animated.gif', 'alpha.avif', 'drawing.svg', 'photo.png'])
    expect((await run(worker, server.img(`img/${file}`), { fmt: 'Original' })).data).toEqual(fixture(file))
  expect((await run(worker, server.img('img/photo.jpg'), { fmt: 'JPG' })).data).toEqual(fixture('photo.jpg'))
  const smaller = await run(worker, server.img('img/photo.jpg'), { fmt: 'JPG', q: 30 }, { picked: true })
  expect(smaller.data!.length).toBeLessThan(fixture('photo.jpg').length)
})

test('PNG levels get smaller', async ({ browserWithExtension: { worker, server } }) => {
  const sizes = []
  for (const png of [0, 1, 2] as const) sizes.push((await run(worker, server.img('img/photo.png'), { fmt: 'PNG', png })).data!.length)
  expect(sizes[0]).toBeLessThanOrEqual(fixture('photo.png').length)
  expect(sizes[1]).toBeLessThan(sizes[0]!)
  expect(sizes[2]).toBeLessThan(sizes[1]!)
})

test('an animated GIF gives its first frame', async ({ page, browserWithExtension: { worker, server } }) => {
  await start(page, server)
  const { data } = await run(worker, server.img('img/animated.gif'), { fmt: 'PNG' })
  expect((await compare(worker, data!, 'image/png')).first).toEqual([200, 30, 30, 255])
})

test('a drawing without a size takes the one on screen', async ({ page, browserWithExtension: { worker, server } }) => {
  await start(page, server)
  const { data } = await run(worker, server.img('img/drawing.svg'), { fmt: 'PNG' }, { view: [480, 360] })
  expect(await compare(worker, data!, 'image/png')).toMatchObject({ w: 480, h: 360, first: [11, 110, 79, 255], middle: [255, 255, 255, 255] })
})

test('what is not an image is refused', async ({ browserWithExtension: { worker, server } }) => {
  expect(await run(worker, server.img('login.png'), { fmt: 'Original' })).toMatchObject({ error: 'type' })
  expect(await run(worker, server.img('missing.png'), { fmt: 'PNG' })).toMatchObject({ error: 'fetch' })
  expect(await run(worker, 'http://127.0.0.1:1/x.png', { fmt: 'PNG' })).toMatchObject({ error: 'fetch' })
})

test('too many pixels is an error, and the engine keeps working', async ({ browserWithExtension: { worker, server } }) => {
  const huge = `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="12000" height="12000"/>')}`
  expect(await run(worker, huge, { fmt: 'PNG' })).toMatchObject({ error: 'size' })
  expect(await run(worker, server.img('img/photo.jpg'), { fmt: 'PNG' })).toMatchObject({ fmt: 'PNG' })
})

test('a new request ends the previous one of its group at once', async ({ browserWithExtension: { worker, server } }) => {
  const slow = `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="5000" height="5000"><rect width="4000" height="4500" fill="red"/></svg>')}`
  const first = run(worker, slow, { fmt: 'PNG' }, { group: 'panel' })
  await new Promise((done) => setTimeout(done, 600))
  const second = await run(worker, server.img('img/photo.jpg'), { fmt: 'JPG' }, { group: 'panel' })
  expect(second.data).toEqual(fixture('photo.jpg'))
  expect(second.ms).toBeLessThan(150)
  expect(await first).toMatchObject({ error: 'stopped' })
})

test('an action takes over the same conversion already running for the panel', async ({ browserWithExtension: { worker, server } }) => {
  const url = server.img('img/photo.jpg?shared')
  const panel = run(worker, url, { fmt: 'PNG' }, { group: 'panel' })
  await new Promise((done) => setTimeout(done, 20))
  const action = run(worker, url, { fmt: 'PNG' }, { group: 'action' })
  await new Promise((done) => setTimeout(done, 20))
  const other = await run(worker, url, { fmt: 'JPG' }, { group: 'panel' })
  expect(other).toMatchObject({ fmt: 'JPG' })
  expect(await action).toMatchObject({ fmt: 'PNG' })
  expect((await panel).data).toEqual((await action).data)
})

test('the same request again is answered from memory', async ({ browserWithExtension: { worker, server } }) => {
  const url = server.img('img/photo.jpg?again')
  await run(worker, url, { fmt: 'AVIF' })
  const before = server.log.length
  const again = await run(worker, url, { fmt: 'AVIF' })
  expect(server.log.length).toBe(before)
  expect(again.ms).toBeLessThan(30)
})

test('the engine closes when it is no longer used', async ({ browserWithExtension: { worker, server } }) => {
  await worker.evaluate(async () => {
    if (await chrome.offscreen.hasDocument()) await chrome.offscreen.closeDocument()
    await chrome.offscreen.createDocument({ url: 'engine.html?idle=300', reasons: ['WORKERS' as never], justification: 'test' })
  })
  expect(await run(worker, server.img('img/photo.jpg'), { fmt: 'PNG' })).toMatchObject({ fmt: 'PNG' })
  expect(await worker.evaluate(() => chrome.offscreen.hasDocument())).toBe(true)
  await expect.poll(() => worker.evaluate(() => chrome.offscreen.hasDocument())).toBe(false)
  expect(await run(worker, server.img('img/photo.jpg'), { fmt: 'JPG' })).toMatchObject({ fmt: 'JPG' })
})
