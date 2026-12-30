/**
 * The offscreen document. It downloads images and hands them to workers, which can be ended at any moment.
 * It closes itself when nobody has asked for anything in a while.
 */
import { MIME, resolve } from '../shared/formats.ts'
import { fetchImage } from '../shared/fetch.ts'
import type { Failure } from '../shared/messages.ts'
import { sniff } from '../shared/sniff.ts'
import type { Encoded, EncodeReply, EncodeRequest } from './encode.worker.ts'
import type { EngineReply, EngineRequest, RunRequest } from './protocol.ts'

const IDLE = Number(new URLSearchParams(location.search).get('idle') ?? 30_000)

type Outcome = Omit<EngineReply, 'id'>
type Task = { key: string; group: string; stop: AbortController; outcome: Promise<Outcome> }

let source: { url: string; blob: Blob } | undefined
let result: { key: string; outcome: Outcome } | undefined
let spare: Worker | undefined
const running = new Set<Task>()
let timer: ReturnType<typeof setTimeout> | undefined
let hrefs: string[] = []

navigator.serviceWorker.addEventListener('message', async ({ data }: MessageEvent<EngineRequest>) => {
  clearTimeout(timer)
  if (data.op === 'run') {
    const outcome = await start(data)
    ;(await navigator.serviceWorker.ready).active?.postMessage({ id: data.id, ...outcome } satisfies EngineReply)
  } else stopGroup(data.group)
  clearTimeout(timer)
  if (!running.size) timer = setTimeout(() => close(), IDLE)
})
navigator.serviceWorker.startMessages()

function stopGroup(group: string, except?: Task) {
  for (const task of running) if (task.group === group && task !== except) task.stop.abort()
}

/** The same conversion runs once: a click takes over the one that was measuring the size. */
function start(request: RunRequest): Promise<Outcome> {
  const { group, replaces, url, choice, picked, view } = request
  const key = JSON.stringify([url, choice, picked, choice.fmt === 'PNG' && request.copy, view])
  const same = [...running].find((task) => task.key === key)
  stopGroup(group, same)
  if (replaces) stopGroup(replaces, same)
  if (same) {
    same.group = group
    return same.outcome
  }
  if (result?.key === key) return Promise.resolve(result.outcome)
  const stop = new AbortController()
  const task: Task = { key, group, stop, outcome: run(request, stop.signal) }
  running.add(task)
  return task.outcome.then((outcome) => {
    running.delete(task)
    if (!outcome.error) result = { key, outcome }
    return outcome
  })
}

async function run({ url, choice, picked, copy, view }: RunRequest, signal: AbortSignal): Promise<Outcome> {
  try {
    const blob = await download(url, signal)
    const original = sniff(await blob.slice(0, 4096).bytes())
    if (!original) return { error: 'type' }
    const job = resolve(choice, original, picked)
    const typed = blob.slice(0, blob.size, MIME[original])
    const { blob: made, white } = job.intact ? { blob: typed } : await convert(typed, original === 'SVG', { job, copy }, view, signal)
    return { blob: made, href: link(made), fmt: job.fmt, original, ...(white && { white }) }
  } catch (error) {
    if (signal.aborted) return { error: 'stopped' }
    return { error: typeof error === 'string' ? (error as Failure) : 'fetch' }
  }
}

async function download(url: string, signal: AbortSignal): Promise<Blob> {
  if (source?.url === url) return source.blob
  const blob = await (await fetchImage(url, signal)).blob()
  source = { url, blob }
  return blob
}

/** Keeps the last few: a download may still be reading the previous one. */
function link(blob: Blob): string {
  const href = URL.createObjectURL(blob)
  hrefs.push(href)
  if (hrefs.length > 4) URL.revokeObjectURL(hrefs.shift()!)
  return href
}

function encode(request: EncodeRequest, signal: AbortSignal): Promise<Encoded> {
  signal.throwIfAborted()
  const worker = spare ?? new Worker('encode.js')
  spare = undefined
  return new Promise((resolve, reject) => {
    signal.addEventListener('abort', () => {
      worker.terminate()
      reject('stopped')
    })
    worker.onerror = () => {
      worker.terminate()
      reject('encode')
    }
    worker.onmessage = ({ data }: MessageEvent<EncodeReply>) => {
      if ('blob' in data) {
        spare?.terminate()
        spare = worker
        resolve(data)
      } else {
        // The codec does not survive a failure such as running out of memory.
        worker.terminate()
        reject(data.error)
      }
    }
    worker.postMessage(request, request.source instanceof ImageBitmap ? [request.source] : [])
  })
}

async function convert(source: Blob, svg: boolean, how: Omit<EncodeRequest, 'source'>, view: [number, number], signal: AbortSignal): Promise<Encoded> {
  if (svg) return encode({ source: await rasterize(source, view), ...how }, signal)
  try {
    return await encode({ source, ...how }, signal)
  } catch (error) {
    if (error !== 'type') throw error
    // Pages show files that are cut short as far as they go. Workers refuse them.
    return encode({ source: await rasterize(source, [0, 0]), ...how }, signal)
  }
}

/** Workers cannot draw SVG. The size is its own or, without one, the size on screen. */
async function rasterize(file: Blob, [w, h]: [number, number]): Promise<ImageBitmap> {
  const image = new Image()
  // `decode` never answers here when a file is cut short.
  const loaded = new Promise((resolve, reject) => {
    image.onload = resolve
    image.onerror = () => reject('type')
  })
  image.src = URL.createObjectURL(file)
  await loaded.finally(() => URL.revokeObjectURL(image.src))
  const scale = Math.max(1, w / (image.naturalWidth || w), h / (image.naturalHeight || h))
  const [width, height] = [Math.round((image.naturalWidth || w) * scale), Math.round((image.naturalHeight || h) * scale)]
  if (width * height > 100_000_000) throw 'size'
  const canvas = new OffscreenCanvas(width, height)
  canvas.getContext('2d')!.drawImage(image, 0, 0, width, height)
  return canvas.transferToImageBitmap()
}
