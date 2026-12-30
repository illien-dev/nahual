export type Format = 'PNG' | 'JPG' | 'WebP' | 'AVIF' | 'GIF' | 'TIFF' | 'BMP' | 'ICO' | 'SVG'
/** PNG quality: lossless, 256 colors or 64 colors. */
export type Level = 0 | 1 | 2

/** What the user asks for. */
export interface Choice {
  fmt: Format | 'Original'
  q: number
  png: Level
}

/** What has to be produced for one particular image. */
export interface Job {
  fmt: Format
  q: number
  png: Level
  /** Deliver the original bytes. */
  intact: boolean
}

/** Formats any image converts to. SVG is missing because pixels cannot become drawings. */
export const TARGETS: readonly Format[] = ['PNG', 'JPG', 'WebP', 'AVIF', 'GIF', 'TIFF', 'BMP', 'ICO']
/** What can be chosen for copying. PNG goes first: it always works. */
export const COPY_FORMATS: readonly Choice['fmt'][] = ['PNG', 'Original', ...TARGETS.slice(1)]

export const MIME: Record<Format, string> = {
  PNG: 'image/png',
  JPG: 'image/jpeg',
  WebP: 'image/webp',
  AVIF: 'image/avif',
  GIF: 'image/gif',
  TIFF: 'image/tiff',
  BMP: 'image/bmp',
  ICO: 'image/x-icon',
  SVG: 'image/svg+xml',
}

export const EXTENSION: Record<Format, string> = {
  PNG: 'png',
  JPG: 'jpg',
  WebP: 'webp',
  AVIF: 'avif',
  GIF: 'gif',
  TIFF: 'tif',
  BMP: 'bmp',
  ICO: 'ico',
  SVG: 'svg',
}

export const isLossy = (fmt: Choice['fmt']) => fmt === 'JPG' || fmt === 'WebP' || fmt === 'AVIF'

/** `picked` means the quality was set by hand for this image, so an image in the same format is recompressed below 100. */
export function resolve(choice: Choice, original: Format | null, picked = false): Job {
  if (choice.fmt === 'Original') {
    return original ? { fmt: original, q: 100, png: 0, intact: true } : { fmt: 'PNG', q: choice.q, png: 0, intact: false }
  }
  const { fmt, q, png } = choice
  const recompress = fmt === 'PNG' || (picked && isLossy(fmt) && q < 100)
  return { fmt, q, png, intact: fmt === original && !recompress }
}
