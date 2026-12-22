import { fetchImage } from '../shared/fetch.ts'
import type { Format } from '../shared/formats.ts'
import { sniff } from '../shared/sniff.ts'
import { asPageOrSilent } from './referer.ts'

const SAMPLE = 4096
const LIMIT = 200

type Head = { fmt: Format | null; bytes?: number }
const known = new Map<string, Head>()

/** The real format and weight of an image, from its first bytes. `fmt` is null when it is not an image. */
export async function head(url: string, page?: string, policy?: string): Promise<Head> {
  const cached = known.get(url)
  if (cached) return cached
  const found = await asPageOrSilent(url, page, policy, () => read(url))
  if (found.fmt && !url.startsWith('data:')) {
    known.set(url, found)
    if (known.size > LIMIT) known.delete(known.keys().next().value!)
  }
  return found
}

async function read(url: string): Promise<Head> {
  const stop = new AbortController()
  const response = await fetchImage(url, stop.signal, { Range: `bytes=0-${SAMPLE - 1}` })
  const total = response.status === 206 ? response.headers.get('content-range')?.split('/')[1] : response.headers.get('content-length')
  const sample = new Uint8Array(SAMPLE)
  let length = 0
  for await (const chunk of response.body as unknown as AsyncIterable<Uint8Array>) {
    const part = chunk.subarray(0, SAMPLE - length)
    sample.set(part, length)
    length += part.length
    if (length === SAMPLE) break
  }
  stop.abort()
  return { fmt: sniff(sample.subarray(0, length)), ...(Number(total) && { bytes: Number(total) }) }
}
