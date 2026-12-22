/** Wraps AV1 key frames in an AVIF file. Layout from ISO/IEC 23008-12 and the AV1 image format specification. */

const ascii = (text: string) => Uint8Array.from(text, (c) => c.charCodeAt(0))
const u16 = (...n: number[]) => Uint8Array.from(n.flatMap((v) => [v >> 8, v]))
const u32 = (...n: number[]) => Uint8Array.from(n.flatMap((v) => [v >>> 24, v >> 16, v >> 8, v]))
const u8 = (...n: number[]) => Uint8Array.from(n)

function join(...parts: Uint8Array[]): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0))
  let at = 0
  for (const part of parts) {
    out.set(part, at)
    at += part.length
  }
  return out
}

function box(type: string, ...content: Uint8Array[]) {
  const body = join(...content)
  return join(u32(body.length + 8), ascii(type), body)
}

const fullBox = (type: string, version: number, ...content: Uint8Array[]) => box(type, u8(version, 0, 0, 0), ...content)

const SEQUENCE_HEADER = 1
const TEMPORAL_DELIMITER = 2

/** Splits a key frame into its units and describes it for the `av1C` property. */
function parse(frame: Uint8Array) {
  const units: { type: number; start: number; body: number; end: number }[] = []
  for (let at = 0; at < frame.length; ) {
    const head = frame[at]!
    let body = at + (head & 4 ? 2 : 1)
    let size = 0
    if (head & 2) {
      for (let shift = 0; ; shift += 7) {
        const byte = frame[body++]!
        size += (byte & 127) * 2 ** shift
        if (!(byte & 128)) break
      }
    } else size = frame.length - body
    units.push({ type: (head >> 3) & 15, start: at, body, end: body + size })
    at = body + size
  }
  const header = units.find((u) => u.type === SEQUENCE_HEADER)
  if (!header) throw new Error('no sequence header')

  let bit = header.body * 8
  const read = (count: number) => {
    let value = 0
    for (; count; count--, bit++) value = value * 2 + ((frame[bit >> 3]! >> (7 - (bit & 7))) & 1)
    return value
  }
  const profile = read(3)
  read(1)
  let level: number
  let tier = 0
  if (read(1)) level = read(5)
  else {
    if (read(1)) throw new Error('unexpected timing')
    read(1 + 5 + 12)
    level = read(5)
    tier = level > 7 ? read(1) : 0
  }
  const subsampled = profile === 1 ? 0 : 12
  return {
    config: u8(0x81, (profile << 5) | level, (tier << 7) | subsampled, 0),
    data: join(...units.filter((u) => u.type !== TEMPORAL_DELIMITER).map((u) => frame.subarray(u.start, u.end))),
  }
}

export function avif(w: number, h: number, color: Uint8Array, alpha?: Uint8Array): Uint8Array<ArrayBuffer> {
  const items = [color, ...(alpha ? [alpha] : [])].map(parse)
  const [main, mask] = items
  const properties = [
    fullBox('ispe', 0, u32(w, h)),
    fullBox('pixi', 0, u8(3, 8, 8, 8)),
    box('av1C', main!.config),
    // BT.709 primaries and matrix, sRGB transfer, full range.
    box('colr', ascii('nclx'), u16(1, 13, 1), u8(0x80)),
  ]
  const ESSENTIAL = 0x80
  const associations = [u16(1), u8(4, 1, 2, ESSENTIAL | 3, 4)]
  if (mask) {
    properties.push(box('av1C', mask.config), fullBox('auxC', 0, ascii('urn:mpeg:mpegB:cicp:systems:auxiliary:alpha\0')))
    associations.push(u16(2), u8(4, 1, 2, ESSENTIAL | 5, 6))
  }
  const brand = box('ftyp', ascii('avif'), u32(0), ascii('avifmif1miaf'))
  const meta = (offset: number) => {
    let at = offset
    const locations = items.map(({ data }, i) => {
      const entry = join(u16(i + 1, 0, 1), u32(at, data.length))
      at += data.length
      return entry
    })
    return fullBox(
      'meta',
      0,
      fullBox('hdlr', 0, u32(0), ascii('pict'), new Uint8Array(13)),
      fullBox('pitm', 0, u16(1)),
      fullBox('iloc', 0, u8(0x44, 0), u16(items.length), ...locations),
      fullBox('iinf', 0, u16(items.length), ...items.map((_, i) => fullBox('infe', 2, u16(i + 1, 0), ascii('av01\0')))),
      ...(mask ? [fullBox('iref', 0, box('auxl', u16(2, 1, 1)))] : []),
      box('iprp', box('ipco', ...properties), fullBox('ipma', 0, u32(items.length), ...associations)),
    )
  }
  const offset = brand.length + meta(0).length + 8
  return join(brand, meta(offset), box('mdat', ...items.map((i) => i.data)))
}
