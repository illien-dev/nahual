// Measures the extension and the helper on this computer and writes docs/performance.md. Run it with `cargo xtask measure`.
import { spawn, spawnSync } from 'node:child_process'
import { readFileSync, statSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { cpus, release } from 'node:os'
import { performance } from 'node:perf_hooks'
import { launch } from '../e2e/fixtures.ts'

if (process.platform === 'win32' && !process.env.NAHUAL_ISOLATED) throw new Error('It would use your clipboard: run cargo xtask measure')

const ORIGIN = 'chrome-extension://mehiagkbkcdeillagmjacjfkgnfdegig/'
const rows = []
const row = (what, value, unit, goal) => {
  rows.push([what, value, unit, goal])
  console.log(what, value, unit)
}
const sorted = (list) => list.toSorted((a, b) => a - b)
const at = (list, share) => sorted(list)[Math.min(list.length - 1, Math.floor(list.length * share))]
const round = (n) => (n < 1 ? Number(n.toPrecision(2)) : n < 10 ? Math.round(n * 10) / 10 : Math.round(n))
const pause = (ms) => new Promise((done) => setTimeout(done, ms))

const { context, worker, server, profile, close } = await launch()
const page = await context.newPage()

/** A landscape of 2400 × 1800, always the same. Its grain makes it as heavy as the most detailed wallpaper of Windows. */
await page.goto(server.page('draw'))
const photo = Buffer.from(
  await page.evaluate(async () => {
    const [w, h] = [2400, 1800]
    let seed = 1
    const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647
    const canvas = new OffscreenCanvas(w, h)
    const g = canvas.getContext('2d')
    const sky = g.createLinearGradient(0, 0, 0, h)
    for (const [stop, color] of [[0, '#2b4a78'], [0.45, '#e9b48a'], [0.5, '#58707f'], [1, '#16242e']]) sky.addColorStop(stop, color)
    g.fillStyle = sky
    g.fillRect(0, 0, w, h)
    for (let layer = 0; layer < 6; layer++) {
      g.fillStyle = `hsl(${205 + layer * 6} ${18 + layer * 4}% ${46 - layer * 7}%)`
      g.beginPath()
      g.moveTo(0, h)
      let y = h * (0.3 + layer * 0.1)
      for (let x = 0; x <= w; x += 6) g.lineTo(x, (y += (random() - 0.5) * 14))
      g.lineTo(w, h)
      g.fill()
    }
    const pixels = g.getImageData(0, 0, w, h)
    for (let i = 0; i < pixels.data.length; i++) if (i % 4 !== 3) pixels.data[i] += (random() - 0.5) * 14
    g.putImageData(pixels, 0, 0)
    return (await (await canvas.convertToBlob({ type: 'image/webp', quality: 0.9 })).bytes()).toBase64()
  }),
  'base64',
)
const images = createServer((_, response) => response.writeHead(200, { 'content-type': 'image/webp', 'cache-control': 'max-age=3600' }).end(photo))
await new Promise((done) => images.listen(0, done))
const url = `http://localhost:${images.address().port}/photo.webp`

// Loading a page and moving over it, as Chromium's own profiler sees it.
const cdp = await context.newCDPSession(page)
const trace = async (work) => {
  const events = []
  const add = ({ value }) => events.push(...value)
  cdp.on('Tracing.dataCollected', add)
  await cdp.send('Tracing.start', { transferMode: 'ReportEvents', traceConfig: { includedCategories: ['devtools.timeline', 'v8'] } })
  await work()
  const done = new Promise((resolve) => cdp.once('Tracing.tracingComplete', resolve))
  await cdp.send('Tracing.end')
  await done
  cdp.off('Tracing.dataCollected', add)
  return events.filter((e) => e.ph === 'X' && JSON.stringify(e.args).includes('/content.js'))
}
const grid = server.page(`<div style="display:grid;grid-template-columns:repeat(40,1fr);height:800px">${'<a><b>x</b></a>'.repeat(200)}</div>`)
const loads = []
for (let i = 0; i < 15; i++) {
  const events = await trace(async () => {
    await page.goto(grid)
    await pause(60)
  })
  loads.push(events.filter((e) => e.name === 'EvaluateScript').reduce((sum, e) => sum + e.dur, 0) / 1000)
}
row('Running `content.js` when a page loads (median)', round(at(loads.slice(1), 0.5)), 'ms', 1)

const moves = await trace(async () => {
  for (let i = 0; i < 600; i++) await page.mouse.move((i * 37) % 1000, (i * 23) % 800)
})
const calls = moves.filter((e) => e.name === 'FunctionCall').map((e) => e.dur / 1000)
if (calls.length < 600) throw new Error(`only ${calls.length} calls were seen`)
row(`Each pointer event on a page (95th percentile of ${calls.length})`, round(at(calls, 0.95)), 'ms', 0.1)

// Converting. The page asks as the button does and waits for the answer.
await page.goto(server.page(`<img width=600>`))
const ask = (request, stopAfter = 0) =>
  worker.evaluate(
    async ([url, request, stopAfter]) => {
      const tab = (await chrome.tabs.query({})).find((t) => t.url === url)
      const [frame] = await chrome.scripting.executeScript({
        target: { tabId: tab.id },
        args: [request, stopAfter],
        func: async (request, stopAfter) => {
          let start = performance.now()
          const reply = chrome.runtime.sendMessage(request)
          if (stopAfter) {
            await new Promise((done) => setTimeout(done, stopAfter))
            start = performance.now()
            chrome.runtime.sendMessage({ op: 'stop' })
          }
          return { ...(await reply), ms: performance.now() - start }
        },
      })
      return frame.result
    },
    [page.url(), request, stopAfter],
  )
const request = (op, fmt, url) => ({ op, url, name: url, choice: { fmt, q: 85, png: 0 }, picked: false, view: [1200, 900] })
/** A new address every time, already shown by the page: a result that was kept from before would not be a measurement. */
let count = 0
async function fresh() {
  const address = `${url}?${count++}`
  await page.locator('img').evaluate((img, address) => ((img.src = address), img.decode()), address)
  return address
}
async function repeat(times, op, fmt) {
  const list = []
  for (let i = 0; i < times; i++) {
    const reply = await ask(request(op, fmt, await fresh()))
    if (reply.fmt !== fmt) throw new Error(JSON.stringify(reply))
    list.push(reply.ms)
  }
  return list
}
await page.bringToFront()
const copies = await repeat(9, 'copy', 'PNG')
row('Copying a photo as PNG, loading the converter (once)', round(copies[0]), 'ms')
row('Copying a photo as PNG (median)', round(at(copies.slice(1), 0.5)), 'ms', 300)
row('Converting it to AVIF (median)', round(at((await repeat(9, 'size', 'AVIF')).slice(1), 0.5)), 'ms', 200)
row('Downloading it as lossless PNG (median)', round(at(await repeat(5, 'save', 'PNG'), 0.5)), 'ms', 3000)
const stops = []
for (let i = 0; i < 5; i++) {
  const reply = await ask(request('size', 'PNG', await fresh()), 250)
  if (reply.error !== 'stopped') throw new Error(`nothing to stop: ${JSON.stringify(reply)}`)
  stops.push(reply.ms)
}
row('Stopping a conversion (slowest of 5)', round(Math.max(...stops)), 'ms', 50)

const engine = () => worker.evaluate(() => chrome.offscreen.hasDocument())
await ask(request('size', 'JPG', await fresh()))
if (!(await engine())) throw new Error('the engine should be loaded')
const idle = performance.now()
while ((await engine()) && performance.now() - idle < 45_000) await pause(500)
row('Time until an unused converter leaves the memory', (await engine()) ? 'never' : round((performance.now() - idle) / 1000), 's', 32)
const browser = context.browser()?.version() ?? (await page.evaluate(() => navigator.userAgent.match(/Chrome\/([\d.]+)/)[1]))
images.close()

// The helper, alone: how the browser starts it and talks to it.
if (process.platform === 'win32') {
  const frame = (message) => {
    const text = Buffer.from(JSON.stringify(message))
    const size = Buffer.alloc(4)
    size.writeUInt32LE(text.length)
    return Buffer.concat([size, text])
  }
  const file = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10]), Buffer.alloc((1 << 20) - 8, 7)])
  const [last, whole] = [[], []]
  for (let i = 0; i < 15; i++) {
    const start = performance.now()
    const child = spawn('dist/extension/nahual-setup.exe', [ORIGIN], { env: { ...process.env, LOCALAPPDATA: profile } })
    const answer = new Promise((done) => child.stdout.once('data', done))
    child.stdin.write(frame({ op: 'begin', name: 'photo', fmt: 'PNG', size: file.length }))
    await new Promise((done) => child.stdin.write(frame({ op: 'data', b64: file.toString('base64') }), done))
    const sent = performance.now()
    child.stdin.end(frame({ op: 'end' }))
    const text = (await answer).subarray(4).toString()
    if (text !== '{"ok":true}') throw new Error(text)
    last.push(performance.now() - sent)
    whole.push(performance.now() - start)
    await new Promise((done) => child.once('exit', done))
  }
  row('Helper: from the last byte of a 1 MB file to the clipboard (median)', round(at(last, 0.5)), 'ms', 20)
  row('Helper: the whole visit, starting the program included (median)', round(at(whole, 0.5)), 'ms')
  const left = spawnSync('tasklist', ['/fi', 'imagename eq nahual-setup.exe', '/nh']).stdout.toString().match(/nahual/g)?.length ?? 0
  row('Helper: programs left running', left, '', 0)
}
await close()

const sizes = [
  ['`content.js`, on every page', 'content.js', 6],
  ['`ui.js`, on a page when the first image is pointed at', 'ui.js', 25],
  ['`codec.wasm`, when something is converted', 'codec.wasm', 400],
  ['Helper and its installer, one file', 'nahual-setup.exe', 500],
].map(([what, name, goal]) => [what, round(statSync(`dist/extension/${name}`).size / 1024), 'KB', goal])

const table = (rows) =>
  ['| | Measured | Goal |', '|---|---:|---:|', ...rows.map(([what, value, unit, goal]) => `| ${what} | ${`${value} ${unit}`.trim()} | ${goal === undefined ? '' : goal ? `≤ ${goal} ${unit}`.trim() : '0'} |`)].join('\n')
const missed = [...sizes, ...rows].filter(([, value, , goal]) => goal !== undefined && !(value <= goal))
const { version } = JSON.parse(readFileSync('package.json', 'utf8'))
writeFileSync(
  'docs/performance.md',
  `# Performance

Written by \`cargo xtask measure\` for version ${version} on ${new Date().toISOString().slice(0, 10)}. Do not edit it by hand.

${cpus()[0].model.trim()}, ${cpus().length} threads, ${process.platform === 'win32' ? 'Windows' : process.platform} ${release()}, Chromium ${browser}.

## Size

${table(sizes)}

\`cargo xtask check\` fails when a file grows past its limit in \`budgets.json\`.

## Speed and memory

${table(rows)}

The photo is drawn by the script, so it is the same on every computer: 2400 × 1800, WebP, ${round(photo.length / 1024)} KB, served from the same computer, and every measurement uses a new address so that no result is reused. Times include every message between the page, the service worker and the converter. The browser has no window during the test.
`,
)
if (missed.length) {
  console.error('Goals missed:', missed.map(([what, value]) => `${what}: ${value}`).join('; '))
  process.exitCode = 1
}
