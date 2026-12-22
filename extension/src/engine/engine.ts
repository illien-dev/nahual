/**
 * The offscreen document. It downloads images and hands them to workers, which can be ended at any moment.
 * It closes itself when nobody has asked for anything in a while.
 */
import { MIME, resolve } from '../shared/formats.ts'
import type { Failure } from '../shared/messages.ts'
import { sniff } from '../shared/sniff.ts'
import type { EncodeReply, EncodeRequest } from './encode.worker.ts'
import type { EngineReply, EngineRequest, RunRequest } from './protocol.ts'

const ACCEPT = 'image/avif,image/webp,image/apng,image/svg+xml,image/*,*/*;q=0.8'
const IDLE = Number(new URLSearchParams(location.search).get('idle') ?? 30_000)

type Outcome = Omit<EngineReply, 'id'>

let source: { url: string; blob: Blob } | undefined
let result: { key: string; outcome: Outcome } | undefined
let spare: Worker | undefined
const running = new Map<string, AbortController>()
let timer: ReturnType<typeof setTimeout> | undefined
let hrefs: string[] = []

navigator.serviceWorker.addEventListener('message', async ({ data }: MessageEvent<EngineRequest>) => {
  clearTimeout(timer)
  running.get(data.group)?.abort()
  if (data.op === 'run') {
    const outcome = await run(data)
    ;(await navigator.serviceWorker.ready).active?.postMessage({ id: data.id, ...outcome } satisfies EngineReply)
  }
  clearTimeout(timer)
  if (!running.size) timer = setTimeout(() => close(), IDLE)
})
navigator.serviceWorker.startMessages()

async function run(request: RunRequest): Promise<Outcome> {
  const { group, url, choice, picked, copy, view } = request
  const key = JSON.stringify([url, choice, picked, copy, view])
  if (result?.key === key) return result.outcome
  const stop = new AbortController()
  running.set(group, stop)
  try {
    const blob = await download(url, stop.signal)
    const original = sniff(await blob.slice(0, 4096).bytes())
    if (!original) return { error: 'type' }
    const job = resolve(choice, original, picked)
    const typed = blob.slice(0, blob.size, MIME[original])
    const made = job.intact ? typed : await encode({ source: original === 'SVG' ? await rasterize(typed, view) : typed, job, copy }, stop.signal)
    const outcome = { blob: made, href: link(made), fmt: job.fmt, original }
    result = { key, outcome }
    return outcome
  } catch (error) {
    if (stop.signal.aborted) return { error: 'stopped' }
    return { error: typeof error === 'string' ? (error as Failure) : 'fetch' }
  } finally {
    if (running.get(group) === stop) running.delete(group)
  }
}

async function download(url: string, signal: AbortSignal): Promise<Blob> {
  if (source?.url === url) return source.blob
  const response = await fetch(url, { signal, credentials: 'include', headers: { Accept: ACCEPT } })
  if (!response.ok) throw 'fetch'
  const blob = await response.blob()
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

function encode(request: EncodeRequest, signal: AbortSignal): Promise<Blob> {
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
        resolve(data.blob)
      } else {
        // The codec does not survive a failure such as running out of memory.
        worker.terminate()
        reject(data.error)
      }
    }
    worker.postMessage(request, request.source instanceof ImageBitmap ? [request.source] : [])
  })
}

/** Workers cannot draw SVG. The size is its own or, without one, the size on screen. */
async function rasterize(svg: Blob, [w, h]: [number, number]): Promise<ImageBitmap> {
  const image = new Image()
  image.src = URL.createObjectURL(svg)
  try {
    await image.decode()
  } catch {
    throw 'type'
  } finally {
    URL.revokeObjectURL(image.src)
  }
  const scale = Math.max(1, w / (image.naturalWidth || w), h / (image.naturalHeight || h))
  const [width, height] = [Math.round((image.naturalWidth || w) * scale), Math.round((image.naturalHeight || h) * scale)]
  if (width * height > 100_000_000) throw 'size'
  const canvas = new OffscreenCanvas(width, height)
  canvas.getContext('2d')!.drawImage(image, 0, 0, width, height)
  return canvas.transferToImageBitmap()
}
