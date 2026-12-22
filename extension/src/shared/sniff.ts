import type { Format } from './formats.ts'

/** What can come before the first element. One at a time: a pattern for all of them could take forever. */
const PROLOGUE = /^\s*(?:<\?[^]*?\?>|<!--[^]*?-->|<!DOCTYPE\s+(?:\w+:)?svg[^>[]*(?:\[[^\]]*\]\s*)?>)/i

function isSvg(text: string): boolean {
  for (let before = ''; before !== text; ) {
    before = text
    text = text.replace(PROLOGUE, '')
  }
  return /^\s*<(?:\w+:)?svg[\s>/]/i.test(text)
}

/** The real format of a file, read from its first bytes. In `latin1` the byte 0x89 reads as `‰`. */
export function sniff(bytes: Uint8Array): Format | null {
  const text = new TextDecoder('latin1').decode(bytes.subarray(0, 4096))
  const at = (start: number, value: string) => text.startsWith(value, start)
  if (at(0, '‰PNG\r\n\x1a\n')) return 'PNG'
  if (at(0, 'ÿØÿ')) return 'JPG'
  if (at(0, 'GIF8')) return 'GIF'
  if (at(0, 'RIFF') && at(8, 'WEBP')) return 'WebP'
  if (at(4, 'ftyp')) {
    const size = ((bytes[2] ?? 0) << 8) | (bytes[3] ?? 0)
    return /avi[fs]/.test(text.slice(8, size)) ? 'AVIF' : null
  }
  if (at(0, 'BM') && at(6, '\0\0\0\0')) return 'BMP'
  if (at(0, '\0\0\x01\0') && (bytes[4] || bytes[5])) return 'ICO'
  if (at(0, 'II*\0') || at(0, 'MM\0*')) return 'TIFF'
  return isSvg(text.replace(/^ï»¿/, '')) ? 'SVG' : null
}
