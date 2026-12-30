// Takes the screenshots of the Chrome Web Store with the real extension, into brand/store/. After changing how it looks:
// cargo xtask build && cargo xtask isolated node scripts/screenshots.mjs
import { mkdirSync, readFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { launch, settings, Ui } from '../tests/e2e/fixtures.ts'

// It copies an image.
if (process.platform === 'win32' && !process.env.NAHUAL_ISOLATED) throw new Error('It would use your clipboard: run it with cargo xtask isolated')

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url))
const TYPES = { woff2: 'font/woff2', svg: 'image/svg+xml', avif: 'image/avif', webp: 'image/webp', jpg: 'image/jpeg' }
const FILES = { 'outfit.woff2': 'site/public/fonts/outfit.woff2', 'logo.svg': 'brand/logo/nahual-horizontal.svg' }

const TEXT = {
  en: [
    ['Copy or download any image', 'Point at it and two buttons appear.'],
    ['Choose the format and the quality', 'And see the real size before you take it.'],
    ['Know what it really is', 'Its name says JPG. The file is a WebP.'],
    ['Set it once', 'From then on, it is one click.'],
    ['It stays on your computer', 'Images are converted there. No account, no server.'],
  ],
  es: [
    ['Copia o descarga cualquier imagen', 'Apunta a ella y aparecen dos botones.'],
    ['Elige el formato y la calidad', 'Y mira cuánto pesará antes de llevártela.'],
    ['Descubre qué es en realidad', 'Su nombre dice JPG. El archivo es un WebP.'],
    ['Configúralo una vez', 'Después, basta con un clic.'],
    ['No sale de tu equipo', 'Las imágenes se convierten ahí. Sin cuentas ni servidor.'],
  ],
}

const pages = new Map()
const server = createServer((request, response) => {
  const name = decodeURIComponent(request.url.slice(1))
  if (pages.has(name)) return response.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }).end(pages.get(name))
  const type = TYPES[name.split('.').pop()]
  if (!type || name.includes('/')) return response.writeHead(404).end()
  const file = read(FILES[name] ?? `site/public/art/${name}`)
  // The extension asks for the beginning, and learns the size from the answer.
  const range = /^bytes=0-(\d+)$/.exec(request.headers.range ?? '')
  if (!range) return response.writeHead(200, { 'content-type': type, 'content-length': file.length }).end(file)
  const part = file.subarray(0, Number(range[1]) + 1)
  response.writeHead(206, { 'content-type': type, 'content-range': `bytes 0-${part.length - 1}/${file.length}` }).end(part)
})
await new Promise((done) => server.listen(0, done))
const home = `http://localhost:${server.address().port}/`

const scene = ([title, text], content) => `<!doctype html><meta charset="utf-8"><title>Nahual</title><style>
  @font-face { font-family: Outfit; src: url(outfit.woff2) }
  body { margin: 0; height: 500px; display: grid; grid-template-columns: 268px 1fr; gap: 32px; align-items: center; padding: 0 36px; box-sizing: border-box; overflow: hidden; background: #FBF6EF; color: #17131F; font: 17px/1.45 system-ui }
  h1 { font: 700 34px/1.1 Outfit; letter-spacing: -.02em; margin: 26px 0 12px; text-wrap: balance }
  p { margin: 0; text-wrap: pretty }
  figure { margin: 0; justify-self: center }
  figure img { display: block; width: 428px; height: 428px; object-fit: cover; border-radius: 20px }
  figure img.popup { width: auto; height: 460px; border-radius: 16px; box-shadow: 0 12px 40px #17131f33 }
  figcaption { font: 600 15px ui-monospace, Consolas, monospace; margin-top: 12px; text-align: center }
  figure:has(figcaption) img { height: 396px }
</style><div><img src="logo.svg" alt="" height="34"><h1>${title}</h1><p>${text}</p></div><figure>${content}</figure>`

async function shoot(lang) {
  const { context, worker, close } = await launch(lang === 'es' ? 'es-MX' : 'en-US', false, { viewport: { width: 800, height: 500 }, deviceScaleFactor: 1.6, colorScheme: 'light' })
  mkdirSync(new URL('../brand/store/', import.meta.url), { recursive: true })
  await settings(worker)
  const page = await context.newPage()
  const ui = new Ui(worker, page)
  /** Until what the button shows is what the picture needs. */
  const until = async (ready) => {
    for (let i = 0; i < 100; i++) {
      const now = await ui.snapshot()
      if (now && ready(now)) return now
      await page.waitForTimeout(50)
    }
    throw new Error(`The button stayed at ${JSON.stringify(await ui.snapshot())}`)
  }
  const open = async (i, content) => {
    pages.set(`${lang}${i}`, scene(TEXT[lang][i - 1], content))
    await page.mouse.move(2, 2)
    await page.goto(`${home}${lang}${i}`)
    await page.evaluate(() => document.fonts.ready)
  }
  const point = async (chip) => {
    const box = await page.locator('figure img').boundingBox()
    await page.mouse.move(box.x + box.width / 2, box.y + box.height * 0.6, { steps: 4 })
    return until((now) => now.chip.includes(chip))
  }
  const press = async ({ controls }, at) => page.mouse.click(controls[at].x, controls[at].y)
  const save = async (i) => {
    // The animations end.
    await page.waitForTimeout(500)
    await page.screenshot({ path: `brand/store/screenshot-${lang}-${i}.png` })
  }

  await open(1, '<img src="fox.avif" alt="">')
  await point('AVIF')
  await save(1)

  await open(2, '<img src="owl.jpg" alt="">')
  await press(await point('JPG'), 2)
  const { controls } = await until((now) => now.panel)
  const webp = controls.findIndex(({ name }) => name.startsWith('WebP'))
  await press({ controls }, webp)
  await page.waitForTimeout(100)
  await until((now) => !/Calculating|Calculando/.test(now.panel))
  await save(2)

  await open(3, '<img src="raccoon.jpg" alt=""><figcaption>raccoon.jpg</figcaption>')
  await point('WebP')
  await save(3)

  // The real settings, in a tab: a browser without a window does not open them.
  const popup = await context.newPage()
  await popup.addInitScript(() => {
    chrome.tabs.query = async () => [{ url: 'https://example.com/' }]
  })
  await popup.setViewportSize({ width: 372, height: 600 })
  await popup.goto(new URL('popup.html', worker.url()).href)
  const main = popup.locator('main')
  await main.locator('> *').first().waitFor()
  await popup.waitForTimeout(500)
  const image = (await main.screenshot()).toString('base64')
  await popup.close()
  await open(4, `<img class="popup" src="data:image/png;base64,${image}" alt="">`)
  await save(4)

  await open(5, '<img src="hare.webp" alt="">')
  await press(await point('WebP'), 0)
  await until((now) => now.status.includes('PNG'))
  await page.waitForTimeout(250)
  await page.screenshot({ path: `brand/store/screenshot-${lang}-5.png` })
  await close()
}

await Promise.all(['en', 'es'].map(shoot))
server.close()
