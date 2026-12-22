import { type Job, MIME } from '../shared/formats.ts'
import type { Failure } from '../shared/messages.ts'
import { avif } from './avif.ts'
import { codec } from './codec.ts'

export type EncodeRequest = { source: Blob | ImageBitmap; job: Job; copy: boolean }
export type Encoded = { blob: Blob; white?: boolean }
export type EncodeReply = Encoded | { error: Failure }

const MAX_PIXELS = 100_000_000
/** Above this, keeping the exact color of translucent pixels would take too much memory. */
const MAX_PRECISE = 25_000_000

class Refused extends Error {
  reason: Failure
  constructor(reason: Failure) {
    super(reason)
    this.reason = reason
  }
}

onmessage = async ({ data }: MessageEvent<EncodeRequest>) => {
  let reply: EncodeReply
  try {
    reply = await convert(data)
  } catch (error) {
    reply = { error: error instanceof Refused ? error.reason : 'encode' }
  }
  postMessage(reply)
}

async function convert({ source, job, copy }: EncodeRequest): Promise<Encoded> {
  const { fmt, q, png } = job
  // Optimizing the file itself keeps its color profile and 16-bit channels.
  if (fmt === 'PNG' && png === 0 && !copy && source instanceof Blob && source.type === MIME.PNG) {
    const optimized = await codec('optimize', await source.bytes()).catch(() => undefined)
    if (optimized) return file(optimized.bytes, fmt)
    // A damaged file, which still can be decoded.
  }

  const bitmap = source instanceof Blob ? await decode(source) : source
  const { width: w, height: h } = bitmap
  if (w * h > MAX_PIXELS) throw new Refused('size')

  const opaque = source instanceof Blob && source.type === MIME.JPG
  const white = (fmt === 'JPG' || fmt === 'BMP') && !opaque && hasAlpha(bitmap)

  if (fmt === 'JPG' || fmt === 'WebP') {
    const encoded = await draw(bitmap, w, h, { background: fmt === 'JPG' }).canvas.convertToBlob({ type: MIME[fmt], quality: q / 100 })
    // The browser falls back to PNG when a format cannot hold the size.
    if (encoded.type !== MIME[fmt]) throw new Refused('size')
    return { blob: encoded, white }
  }

  const [cw, ch] = fmt === 'ICO' ? [256, 256] : [w, h]
  const context = draw(bitmap, cw, ch, { precise: !opaque && w * h <= MAX_PRECISE })
  const pixels = context.getImageData(0, 0, cw, ch).data
  bitmap.close()

  if (fmt === 'AVIF') return file(await encodeAvif(pixels, w, h, q), fmt)
  if (fmt === 'PNG') return file((await codec(copy && png === 0 ? 'stored' : 'png', pixels, w, h, png)).bytes, fmt)
  if (fmt === 'SVG') throw new Refused('encode')
  return file((await codec(fmt.toLowerCase() as 'gif' | 'tiff' | 'bmp' | 'ico', pixels, cw, ch)).bytes, fmt, white)
}

const file = (bytes: Uint8Array<ArrayBuffer>, fmt: Job['fmt'], white = false): Encoded => ({ blob: new Blob([bytes], { type: MIME[fmt] }), white })

/** Looks at a small copy: enough to tell, and a hundred times quicker than reading every pixel. */
function hasAlpha(bitmap: ImageBitmap): boolean {
  const [w, h] = [Math.min(256, bitmap.width), Math.min(256, bitmap.height)]
  const context = new OffscreenCanvas(w, h).getContext('2d', { willReadFrequently: true })!
  context.drawImage(bitmap, 0, 0, w, h)
  const { data } = context.getImageData(0, 0, w, h)
  for (let i = 3; i < data.length; i += 4) if (data[i]! < 255) return true
  return false
}

async function decode(source: Blob): Promise<ImageBitmap> {
  try {
    return await createImageBitmap(source, { premultiplyAlpha: 'none' })
  } catch {
    throw new Refused('type')
  }
}

/** Fits the image in the canvas, which only changes something for icons. */
function draw(bitmap: ImageBitmap, w: number, h: number, { background = false, precise = false }) {
  const settings = { willReadFrequently: true, colorType: precise ? 'float16' : 'unorm8' } as CanvasRenderingContext2DSettings
  const context = new OffscreenCanvas(w, h).getContext('2d', settings)
  if (!context) throw new Refused('size')
  if (background) {
    context.fillStyle = '#fff'
    context.fillRect(0, 0, w, h)
  }
  const scale = Math.min(w / bitmap.width, h / bitmap.height)
  const [dw, dh] = [Math.max(1, Math.round(bitmap.width * scale)), Math.max(1, Math.round(bitmap.height * scale))]
  context.imageSmoothingQuality = 'high'
  context.drawImage(bitmap, Math.floor((w - dw) / 2), Math.floor((h - dh) / 2), dw, dh)
  return context
}

/** 100 gives 0 and 10 gives 63, the ends of AV1. 85 gives 40: smaller than a JPG at 85, and closer to the original. */
const quantizer = (q: number) => Math.round(q >= 85 ? ((100 - q) * 40) / 15 : 40 + ((85 - q) * 23) / 75)

async function encodeAvif(pixels: Uint8ClampedArray, w: number, h: number, q: number) {
  const { bytes: planes, flag: translucent } = await codec('planes', pixels, w, h)
  const size = w * h
  const color = await encodeFrame(planes.subarray(0, size * 3), w, h, quantizer(q))
  if (!translucent) return avif(w, h, color)
  const mask = new Uint8Array(size * 3).fill(128)
  mask.set(planes.subarray(size * 3))
  // Edges of the mask show more than color does.
  return avif(w, h, color, await encodeFrame(mask, w, h, Math.min(16, quantizer(q))))
}

async function encodeFrame(planes: Uint8Array<ArrayBuffer>, w: number, h: number, quantizer: number): Promise<Uint8Array> {
  const config: VideoEncoderConfig = {
    codec: 'av01.1.16M.08',
    width: w,
    height: h,
    bitrateMode: 'quantizer',
    latencyMode: 'quality',
    // Graphics cards crash some browsers here and take seconds to start.
    hardwareAcceleration: 'prefer-software',
  }
  if (!(await VideoEncoder.isConfigSupported(config)).supported) throw new Refused('size')
  return new Promise((resolve, reject) => {
    const encoder = new VideoEncoder({
      output(chunk) {
        const bytes = new Uint8Array(chunk.byteLength)
        chunk.copyTo(bytes)
        resolve(bytes)
      },
      error: reject,
    })
    encoder.configure(config)
    const frame = new VideoFrame(planes, {
      format: 'I444' as VideoPixelFormat,
      codedWidth: w,
      codedHeight: h,
      timestamp: 0,
      colorSpace: { primaries: 'bt709', transfer: 'iec61966-2-1', matrix: 'bt709', fullRange: true },
    })
    encoder.encode(frame, { keyFrame: true, av1: { quantizer } } as VideoEncoderEncodeOptions)
    frame.close()
    encoder.flush().then(() => encoder.close(), reject)
  })
}
