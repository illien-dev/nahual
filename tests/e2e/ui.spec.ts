import type { Page } from '@playwright/test'
import { clipboard, download, expect, launch, settings, test, Ui } from './fixtures.ts'
import { fixture } from './server.ts'

const BIG = 'width:640px;height:480px;display:block'

test.beforeEach(({ browserWithExtension: { worker } }) => settings(worker))

const open = async (page: Page, url: string, worker: import('@playwright/test').Worker) => {
  await page.goto(url)
  await page.waitForFunction(() => [...document.images].every((i) => i.complete))
  return new Ui(worker, page)
}

for (const [name, html] of Object.entries({
  'an image': `<img id=t src="URL" style="${BIG}">`,
  'a picture': `<picture><source srcset="URL"><img id=t src="/img/photo.png" style="${BIG}"></picture>`,
  'an image button': `<input id=t type=image src="URL" style="${BIG}">`,
  'a CSS background': `<div id=t style="${BIG};background:url(URL)"></div>`,
  'an image under a link that covers more': `<div style="position:relative;width:640px"><img id=t src="URL" style="${BIG}"><p>text</p><a href="#x" style="position:absolute;inset:0"></a></div>`,
  'an image with text on top': `<div style="position:relative;width:640px"><img id=t src="URL" style="${BIG}"><h1 style="position:absolute;inset:0;margin:0;background:rgba(0,0,0,.4)">Title</h1></div>`,
  'an image darkened by a layer': `<div style="position:relative;width:640px"><img id=t src="URL" style="${BIG}"><div style="position:absolute;inset:0;background:#000;opacity:.4"></div></div>`,
  'an image under a faded group': `<div style="position:relative;width:640px"><img id=t src="URL" style="${BIG}"><div style="position:absolute;inset:0;opacity:.3"><div style="height:100%;background:#000"></div></div></div>`,
  'an image under a tint in another color space': `<div style="position:relative;width:640px"><img id=t src="URL" style="${BIG}"><div style="position:absolute;inset:0;background:color-mix(in oklab, #000 10%, transparent)"></div></div>`,
  'the image that can be seen of a pile': `<div style="position:relative;width:640px"><img id=t src="URL" style="${BIG}"><div style="opacity:0"><img src="/img/photo.png" style="${BIG};position:absolute;top:0"></div></div>`,
}))
  test(`the button appears over ${name}`, async ({ page, browserWithExtension: { worker, server } }) => {
    const ui = await open(page, server.page(html.replace('URL', server.img('as/photo.webp/picture.jpg'))), worker)
    await ui.hover('#t')
    await ui.expect({ chip: 'Original WebP' })
    expect(await ui.names()).toEqual(['Copy as PNG', 'Download as PNG', 'More formats and quality'])
  })

test('the button appears when the pointer reaches the image under a bigger link', async ({ page, browserWithExtension: { worker, server } }) => {
  const ui = await open(page, server.page(`<div style="position:relative;width:640px"><p style="height:100px">text</p><img id=t src="${server.img('img/photo.jpg')}" style="${BIG}"><a href="#x" style="position:absolute;inset:0"></a></div>`), worker)
  await page.mouse.move(100, 50)
  await page.waitForTimeout(200)
  expect(await ui.snapshot()).toBeNull()
  await page.mouse.move(100, 300, { steps: 4 })
  await ui.expect({ chip: 'Original JPG' })
  await page.mouse.move(100, 50, { steps: 4 })
  await ui.expectGone()
})

test('the button appears inside open shadow DOM', async ({ page, browserWithExtension: { worker, server } }) => {
  const ui = await open(page, server.page('<x-card style="display:block;width:640px"></x-card>'), worker)
  await page.evaluate(([src, style]) => (document.querySelector('x-card')!.attachShadow({ mode: 'open' }).innerHTML = `<section><img src="${src}" style="${style}"></section>`), [server.img('img/photo.webp'), BIG])
  await ui.hover('x-card')
  await ui.expect({ chip: 'Original WebP' })
})

test('the button works inside a frame', { tag: '@clipboard' }, async ({ page, browserWithExtension: { worker, server } }) => {
  const frame = server.page(`<img src="${server.img('img/photo.webp')}" style="${BIG}">`).replaceAll('"', '&quot;')
  const ui = await open(page, server.page(`<p>text</p><iframe src="${frame}" style="width:700px;height:500px;border:0"></iframe>`), worker)
  await ui.hover('iframe')
  await ui.expect({ chip: 'Original WebP' })
  await ui.click('Copy as PNG')
  await ui.expect({ status: 'Copied as PNG' })
  await page.mouse.move(900, 700)
  await ui.expectGone()
})

test('nothing appears over small, broken or covered images', async ({ page, browserWithExtension: { worker, server } }) => {
  const src = server.img('img/photo.jpg')
  const ui = await open(
    page,
    server.page(`<img id=small src="${src}" style="width:200px;height:40px"><br><img id=broken src="${server.img('login.png')}" style="width:200px;height:100px">
    <div id=covered style="position:relative;width:300px"><img src="${src}" style="width:300px;height:200px;display:block"><div style="position:absolute;inset:0;background:#fff"><p style="margin:0">Menu</p></div></div>
    <video id=video style="width:200px;height:100px"></video>`),
    worker,
  )
  for (const id of ['#small', '#broken', '#covered', '#video']) {
    await ui.hover(id)
    await page.waitForTimeout(250)
    expect(await ui.snapshot(), id).toBeNull()
  }
})

test('the minimum size comes from the settings', async ({ page, browserWithExtension: { worker, server } }) => {
  await settings(worker, { min: 16 })
  const ui = await open(page, server.page(`<div style="padding:60px"><img id=t src="${server.img('img/small.png')}"></div>`), worker)
  await ui.hover('#t')
  await ui.expect({ chip: 'Original PNG' })
  expect(await ui.names(), 'the short button goes at the side').toEqual(['Copy as PNG', 'More formats and quality'])
  expect((await ui.snapshot())!.bar.left).toBeGreaterThanOrEqual(100)
})

test('one click copies and tells the format', { tag: '@clipboard' }, async ({ page, browserWithExtension: { worker, server } }) => {
  const ui = await open(page, server.page(`<img id=t src="${server.img('img/photo.webp')}" style="${BIG}">`), worker)
  await ui.hover('#t')
  await ui.click('Copy as PNG')
  await ui.expect({ status: 'Copied as PNG' })
  expect(await clipboard(page)).toMatchObject({ types: ['image/png'], w: 640, h: 480 })
  await expect.poll(() => ui.names()).toContain('Copy as PNG')
})

test('one click downloads with the default format', async ({ page, browserWithExtension: { worker, server, downloads } }) => {
  await settings(worker, { save: { fmt: 'Original', q: 85, png: 0 } })
  const ui = await open(page, server.page(`<img id=t src="${server.img('as/photo.webp/one-click.jpg')}" style="${BIG}">`), worker)
  await ui.hover('#t')
  await ui.click('Download as WebP')
  await ui.expect({ status: 'Downloaded as WebP' })
  expect(await download(downloads, 'one-click.webp')).toEqual(fixture('photo.webp'))
})

test('the page never sees clicks on the button as its own', async ({ page, browserWithExtension: { worker, server } }) => {
  const ui = await open(page, server.page(`<img id=t src="${server.img('img/photo.webp')}" style="${BIG}"><input id=i>`), worker)
  await page.evaluate(() => {
    ;(window as any).seen = []
    for (const type of ['pointerdown', 'mousedown', 'mouseup', 'click', 'keydown']) document.addEventListener(type, () => (window as any).seen.push(type))
    document.getElementById('i')!.focus()
  })
  await ui.hover('#t')
  await ui.click('More formats and quality')
  await ui.expect({ panel: /Original WebP/ })
  await page.keyboard.press('Escape')
  await expect.poll(async () => (await ui.snapshot())?.panel).toBe('')
  expect(await page.evaluate(() => (window as any).seen)).toEqual([])
  expect(await page.evaluate(() => document.activeElement!.id), 'the focus stays where it was').toBe('i')
})

test('the logo changes shape when the panel opens', async ({ page, browserWithExtension: { worker, server } }) => {
  const ui = await open(page, server.page(`<img id=t src="${server.img('img/photo.jpg')}" style="${BIG}">`), worker)
  await ui.hover('#t')
  await ui.expect({ logo: '' })
  await ui.click('More formats and quality')
  await ui.expect({ logo: 'awake' })
})

test('the panel shows the real size of the file', async ({ page, browserWithExtension: { worker, server, downloads } }) => {
  const ui = await open(page, server.page(`<img id=t src="${server.img('as/photo.jpg/panel.jpg')}" style="${BIG}">`), worker)
  await ui.hover('#t')
  await ui.click('More formats and quality')
  await ui.expect({ panel: /^Original JPG 640 × 480 · 36 KB/ })
  await ui.click('AVIF')
  await ui.expect({ panel: /Quality 85% \d+ KB \d+% smaller than the original/ })
  const shown = Number(/(\d+) KB \d+% smaller/.exec((await ui.snapshot())!.panel)![1])
  await ui.click('Download AVIF')
  await ui.expect({ status: 'Downloaded as AVIF' })
  expect(Math.round((await download(downloads, 'panel.avif')).length / 1000)).toBe(shown)
})

test('the format of the original means the original', async ({ page, browserWithExtension: { worker, server, downloads } }) => {
  const ui = await open(page, server.page(`<img id=t src="${server.img('as/photo.jpg/same.jpg')}" style="${BIG}">`), worker)
  await ui.hover('#t')
  await ui.click('More formats and quality')
  await ui.click(/^JPG/)
  await ui.expect({ panel: /Quality 100% 36 KB same as the original This is the original file, not recompressed\./ })
  const slider = await ui.control('Quality')
  await page.mouse.click(slider.x, slider.y)
  await ui.expect({ panel: /Quality 5\d% \d+ KB \d+% smaller than the original(?! This)/ })
  await ui.click('Download JPG')
  await ui.expect({ status: 'Downloaded as JPG' })
  expect((await download(downloads, 'same.jpg')).length).toBeLessThan(fixture('photo.jpg').length)
})

test('without the helper only PNG can be copied, and the panel says so', { tag: '@clipboard' }, async ({ page, browserWithExtension: { worker, server } }) => {
  const ui = await open(page, server.page(`<img id=t src="${server.img('img/photo.jpg')}" style="${BIG}">`), worker)
  await ui.hover('#t')
  await ui.click('More formats and quality')
  await ui.expect({ panel: /Copy PNG Download$/ })
  await ui.click('WebP')
  await ui.expect({ panel: /Download WebP Copy as PNG$/ })
  await ui.click(/^Copy as PNG$/)
  await ui.expect({ status: 'Copied as PNG' })
})

test('a choice can become the default', async ({ page, browserWithExtension: { worker, server } }) => {
  const ui = await open(page, server.page(`<img id=t src="${server.img('as/photo.jpg/default.jpg')}" style="${BIG}">`), worker)
  await ui.hover('#t')
  await ui.click('More formats and quality')
  await ui.click(/^JPG/)
  await ui.click('Use as my default from now on')
  await ui.click('Download JPG')
  await ui.expect({ status: 'Downloaded as JPG' })
  expect(await worker.evaluate(() => chrome.storage.sync.get('save'))).toEqual({ save: { fmt: 'JPG', q: 85, png: 0 } })
  await expect.poll(() => ui.names()).toContain('Download as JPG')
})

test('white fills transparency only when there is some', async ({ page, browserWithExtension: { worker, server } }) => {
  const ui = await open(page, server.page(`<img id=a src="${server.img('img/alpha.png')}" style="${BIG};height:300px"><img id=b src="${server.img('img/photo.png')}" style="${BIG};height:300px">`), worker)
  for (const [id, note] of [['#a', /white/], ['#b', /^((?!white).)*$/]] as const) {
    await ui.hover(id, { x: 20, y: 280 })
    await ui.click('More formats and quality')
    await ui.click('JPG')
    await ui.expect({ panel: /\d KB \d+% smaller than the original/ })
    await ui.expect({ panel: note })
    await page.keyboard.press('Escape')
  }
})

test('the arrow pressed before the format is known opens the panel when it is', async ({ page, browserWithExtension: { worker, server } }) => {
  const ui = await open(page, server.page(`<img id=t src="${server.img('slow/photo.webp?ms=700')}" style="${BIG}">`), worker)
  await ui.hover('#t')
  await ui.click('More formats and quality')
  expect(await ui.snapshot()).toMatchObject({ chip: '', panel: '' })
  await ui.expect({ panel: /Original WebP/ })
})

test('the panel closes with Escape, outside clicks and scrolling', async ({ page, browserWithExtension: { worker, server } }) => {
  const ui = await open(page, server.page(`<img id=t src="${server.img('img/photo.jpg')}" style="${BIG}"><div style="height:3000px"></div>`), worker)
  for (const close of [() => page.keyboard.press('Escape'), () => page.mouse.click(900, 700), () => page.mouse.wheel(0, 200)]) {
    await page.evaluate(() => scrollTo(0, 0))
    await ui.hover('#t', { x: 30, y: 440 })
    await ui.click('More formats and quality')
    await ui.expect({ panel: /Original JPG/ })
    await close()
    await expect.poll(async () => (await ui.snapshot())?.panel ?? '').toBe('')
  }
})

test('SVG is offered only for an SVG, and is copied as SVG', { tag: '@clipboard' }, async ({ page, browserWithExtension: { worker, server } }) => {
  const ui = await open(page, server.page(`<img id=t src="${server.img('img/drawing.svg')}" style="${BIG}">`), worker)
  await ui.hover('#t')
  await ui.expect({ chip: 'Original SVG' })
  await ui.click('More formats and quality')
  await ui.click(/^SVG/)
  await ui.expect({ panel: /Copy SVG Download$/ })
  await ui.click('Copy SVG')
  await ui.expect({ status: 'Copied as SVG' })
  expect(await clipboard(page)).toEqual({ types: ['image/svg+xml'], svg: expect.stringContaining('<circle') })
  await page.goto(server.page(`<img id=t src="${server.img('img/photo.jpg')}" style="${BIG}">`))
  await ui.hover('#t')
  await ui.click('More formats and quality')
  await ui.expect({ panel: /Original JPG/ })
  expect((await ui.names()).some((n) => n.startsWith('SVG'))).toBe(false)
})

for (const csp of [false, true])
  test(`an insecure page${csp ? ' with a strict policy' : ''} also copies SVG`, { tag: '@clipboard' }, async ({ page, browserWithExtension: { worker, server } }) => {
    const ui = await open(page, server.page(`<img id=t src="${server.img('img/drawing.svg')}" style="${BIG}">`, { host: 'site.test', csp }), worker)
    expect(await page.evaluate(() => isSecureContext)).toBe(false)
    await ui.hover('#t')
    await ui.click('More formats and quality')
    await ui.click(/^SVG/)
    await ui.click('Copy SVG')
    await ui.expect({ status: 'Copied as SVG' })
    await page.goto(server.page('paste'))
    expect(await clipboard(page)).toEqual({ types: ['image/svg+xml'], svg: expect.stringContaining('<circle') })
  })

test('a strict page policy changes nothing', { tag: '@clipboard' }, async ({ page, browserWithExtension: { worker, server } }) => {
  const ui = await open(page, server.page(`<img id=t src="${server.img('img/photo.webp')}" style="${BIG}">`, { csp: true }), worker)
  await ui.hover('#t')
  await ui.click('More formats and quality')
  await ui.expect({ panel: /640 × 480 · 23 KB/ })
  const { controls } = (await ui.snapshot())!
  expect(controls.find((c) => c.name === 'GIF')!.h, 'the styles are applied').toBe(48)
  await ui.click('Copy PNG')
  await ui.expect({ status: 'Copied as PNG' })
})

test('an image made by the page is copied too', async ({ page, browserWithExtension: { worker, server, downloads } }) => {
  const ui = await open(page, server.page(`<img id=t style="${BIG}">`), worker)
  await page.evaluate(async (src) => {
    const image = document.querySelector('img')!
    image.src = URL.createObjectURL(await (await fetch(src)).blob())
    await image.decode()
  }, '/img/photo.webp')
  await ui.hover('#t')
  await ui.expect({ chip: 'Original WebP' })
  await ui.click('Download as PNG')
  await ui.expect({ status: 'Downloaded as PNG' })
  expect((await download(downloads, 'image.png')).subarray(1, 4).toString()).toBe('PNG')
})

test('an image nobody else can fetch says it is blocked', async ({ page, context, browserWithExtension: { worker, server } }) => {
  const ui = await open(page, server.page(`<img id=t src="${server.img('once/photo.jpg')}" style="${BIG}">`), worker)
  await ui.hover('#t')
  await ui.expect({ status: 'Blocked' })
  const opened = context.waitForEvent('page')
  await ui.click('Open')
  await (await opened).close()
})

test('the image on screen at the moment of the click is the one copied', { tag: '@clipboard' }, async ({ page, browserWithExtension: { worker, server } }) => {
  const ui = await open(page, server.page(`<img id=t src="${server.img('img/photo.webp')}" style="${BIG}">`), worker)
  await ui.hover('#t')
  await ui.expect({ chip: 'Original WebP' })
  await page.evaluate((src) => ((document.getElementById('t') as HTMLImageElement).src = src), server.img('img/photo.png'))
  await ui.expect({ chip: 'Original PNG' })
  await ui.click('Copy as PNG')
  await ui.expect({ status: 'Copied as PNG' })
  expect(await clipboard(page)).toMatchObject({ w: 320, h: 240 })
})

test('an open dialog does not disable the button', { tag: '@clipboard' }, async ({ page, browserWithExtension: { worker, server } }) => {
  const ui = await open(page, server.page(`<dialog><img id=t src="${server.img('img/photo.webp')}" style="${BIG}"></dialog>`), worker)
  await page.evaluate(() => document.querySelector('dialog')!.showModal())
  await ui.hover('#t')
  await ui.click('Copy as PNG')
  await ui.expect({ status: 'Copied as PNG' })
})

test('the button stays inside the part of the image that is visible', async ({ page, browserWithExtension: { worker, server } }) => {
  const ui = await open(page, server.page(`<div style="width:500px;height:300px;overflow:hidden"><img id=t src="${server.img('img/photo.webp')}" style="${BIG};width:900px"></div>`), worker)
  await ui.hover('div')
  await ui.expect({ chip: 'Original WebP' })
  await expect.poll(async () => (await ui.snapshot())!.bar).toMatchObject({ right: 488, top: 12 })
})

test('the shortcuts act on the image under the pointer', { tag: '@clipboard' }, async ({ page, browserWithExtension: { worker, server } }) => {
  const ui = await open(page, server.page(`<img id=t src="${server.img('img/photo.webp')}" style="${BIG}">`), worker)
  const press = (op: string) =>
    worker.evaluate(
      async ([url, op]) => {
        const tab = (await chrome.tabs.query({})).find((t) => t.url === url)!
        await chrome.tabs.sendMessage(tab.id!, { op })
      },
      [page.url(), op],
    )
  await ui.hover('#t')
  await ui.expect({ chip: 'Original WebP' })
  await press('copy')
  await ui.expect({ status: 'Copied as PNG' })
})

test('after an update the old button goes away quietly and the new one works', { tag: '@clipboard' }, async () => {
  const { context, worker, server, close } = await launch()
  try {
    const page = await context.newPage()
    const errors: string[] = []
    page.on('console', (m) => m.type() === 'error' && errors.push(m.text()))
    const ui = await open(page, server.page(`<img id=t src="${server.img('img/photo.webp')}" style="${BIG}">`), worker)
    await ui.hover('#t')
    await ui.expect({ chip: 'Original WebP' })
    // Unpacked extensions only survive a reload in developer mode.
    const manager = await context.newPage()
    await manager.goto('chrome://extensions')
    await manager.evaluate(() => (window as any).chrome.developerPrivate.updateProfileConfiguration({ inDeveloperMode: true }))
    await manager.close()
    const updated = context.waitForEvent('serviceworker', { timeout: 5_000 })
    await worker.evaluate(() => void setTimeout(() => chrome.runtime.reload(), 50))
    const again = await updated
    const next = new Ui(again, page)
    // The new script does not see what the old one left, so this is its own.
    const arrived = () =>
      again.evaluate(async (url) => {
        const tab = (await chrome.tabs.query({})).find((t) => t.url === url)
        const [frame] = await chrome.scripting.executeScript({ target: { tabId: tab!.id! }, func: () => !!(globalThis as any).nahual })
        return frame!.result
      }, page.url())
    await expect.poll(arrived, { message: 'the new script is in the page' }).toBe(true)
    await next.click('Copy as PNG')
    await expect(page.locator('nahual-ui'), 'the old button goes away').toHaveCount(0)
    await page.mouse.move(100, 400, { steps: 3 })
    await next.expect({ chip: 'Original WebP' })
    await next.click('Copy as PNG')
    await next.expect({ status: 'Copied as PNG' })
    expect(errors).toEqual([])
  } finally {
    await close()
  }
})

test('turning a site off removes the button at once, and on brings it back', async ({ page, browserWithExtension: { worker, server } }) => {
  const ui = await open(page, server.page(`<img id=t src="${server.img('img/photo.webp')}" style="${BIG}">`), worker)
  await ui.hover('#t')
  await ui.expect({ chip: 'Original WebP' })
  await worker.evaluate(() => chrome.storage.sync.set({ off: ['localhost'] }))
  await ui.expectGone()
  await ui.hover('#t')
  await page.waitForTimeout(250)
  expect(await ui.snapshot()).toBeNull()
  await worker.evaluate(() => chrome.storage.sync.set({ off: [] }))
  await expect
    .poll(async () => {
      await ui.hover('#t')
      await page.waitForTimeout(150)
      return (await ui.snapshot())?.chip
    })
    .toBe('Original WebP')
})

test('a browser in Spanish gets Spanish', async () => {
  const { context, worker, server, close } = await launch('es-MX')
  try {
    const page = await context.newPage()
    const ui = await open(page, server.page(`<img id=t src="${server.img('img/photo.webp')}" style="${BIG}">`), worker)
    await ui.hover('#t')
    await ui.click('Copiar en PNG')
    await ui.expect({ status: 'Copiado en PNG' })
  } finally {
    await close()
  }
})

test('each click saves its own image, however quick the person is', async ({ page, browserWithExtension: { worker, server, downloads } }) => {
  await settings(worker, { save: { fmt: 'Original', q: 85, png: 0 } })
  const half = 'position:absolute;top:0;width:400px;height:400px'
  const ui = await open(page, server.page(`<img src="${server.img('slow/photo.jpg?ms=600')}" style="${half};left:0"><img src="${server.img('slow/photo.webp?ms=1800')}" style="${half};left:450px">`), worker)
  await page.mouse.move(200, 200, { steps: 2 })
  await ui.click(/^Download/)
  await page.mouse.move(650, 200, { steps: 2 })
  await expect.poll(async () => (await ui.snapshot())?.bar.left ?? 0).toBeGreaterThan(450)
  // The format of the first is known by now and the one of the second is not.
  expect(await download(downloads, 'photo.jpg')).toEqual(fixture('photo.jpg'))
  await ui.click(/^Download/)
  expect(await download(downloads, 'photo.webp')).toEqual(fixture('photo.webp'))
  await page.mouse.move(990, 790)
  await ui.expectGone()
})

test('a click while the panel measures uses that work', async ({ page, browserWithExtension: { worker, server } }) => {
  await settings(worker, { save: { fmt: 'AVIF', q: 70, png: 0 } })
  await worker.evaluate(() => {
    const ops: string[] = []
    Object.assign(globalThis, { ops })
    chrome.runtime.onMessage.addListener(({ op }) => void ops.push(op))
  })
  const ui = await open(page, server.page(`<img id=t src="${server.img('img/photo.webp')}" style="${BIG}">`), worker)
  await ui.hover('#t')
  await ui.expect({ chip: 'Original WebP' })
  await ui.click('More formats and quality')
  await ui.click('PNG')
  await expect.poll(() => worker.evaluate(() => (globalThis as any).ops.at(-1))).toBe('size')
  await ui.click(/^Download$/)
  await ui.expect({ status: 'Downloaded as PNG' })
  expect(await worker.evaluate(() => (globalThis as any).ops)).not.toContain('stop')
})

for (const [name, html, hide] of [
  ['the image', '<img id=t referrerpolicy="no-referrer" src="URL" style="STYLE">', false],
  ['the page', '<meta name="referrer" content="no-referrer"><img id=t src="URL" style="STYLE">', false],
  ['the server of the page', '<img id=t src="URL" style="STYLE">', true],
] as const)
  test(`an image is not blocked when ${name} hides where it is shown`, { tag: '@clipboard' }, async ({ page, browserWithExtension: { worker, server } }) => {
    const path = `shy/photo.webp?${encodeURIComponent(name)}`
    const ui = await open(page, server.page(html.replace('URL', server.img(path)).replace('STYLE', BIG), { hide }), worker)
    await ui.hover('#t')
    await ui.expect({ chip: 'Original WebP' })
    await ui.click('Copy as PNG')
    await ui.expect({ status: 'Copied as PNG' })
    // What the server of the page says cannot be known, so the first request fails and the next ones say nothing.
    const told = server.log.filter((r) => r.url.includes(path) && r.headers.referer)
    expect(told.length).toBe(hide ? 1 : 0)
  })

test('each button says what it does after a moment', async ({ page, browserWithExtension: { worker, server } }) => {
  const ui = await open(page, server.page(`<img id=t src="${server.img('img/photo.webp')}" style="${BIG}">`), worker)
  await ui.hover('#t')
  await ui.expect({ chip: 'Original WebP', tip: '' })
  const { x, y } = await ui.control('Download as PNG')
  await page.mouse.move(x, y)
  await ui.expect({ tip: 'Download as PNG' })
})
