import { EXTENSION, type Format } from './formats.ts'

const RESERVED = /^(?:con|prn|aux|nul|com\d|lpt\d|(?:clock|conin|conout)\$)(?:\..*)?$/i
const KNOWN = /\.(?:png|apng|jpe?g|jfif|webp|avif|gif|tiff?|bmp|ico|svgz?|php|aspx?)$/i
const MAX = 120

/** A name taken from the image address that Windows accepts. */
export function fileName(url: string, fmt: Format): string {
  const extension = `.${EXTENSION[fmt]}`
  return stem(url, MAX - extension.length) + extension
}

function stem(url: string, max: number): string {
  if (!/^https?:/i.test(url)) return 'image'
  let name = new URL(url).pathname.split('/').pop() ?? ''
  try {
    name = decodeURIComponent(name)
  } catch {
    // A broken escape sequence: the raw text is still a usable name.
  }
  name = name
    .replace(KNOWN, '')
    // Nobody sees these, and browsers refuse them.
    .replace(/[\p{Cf}\p{Noncharacter_Code_Point}]+/gu, '')
    .replace(/[\p{Cc}<>:"/\\|?*]+/gu, ' ')
    // Browsers refuse names with a tilde that could be a short Windows path.
    .replace(/~/g, '_')
    .slice(0, max)
    .toWellFormed()
    .replace(/\uFFFD$/, '')
    .replace(/^[\s.]+|[\s.]+$/g, '')
  return !name || RESERVED.test(name) ? 'image' : name
}
