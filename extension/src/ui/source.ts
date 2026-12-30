/** What is known about each image on the page, and how to hand it to the extension. */
import type { Format } from '../shared/formats.ts'
import { send } from '../shared/messages.ts'

export interface Source {
  url: string
  fmt: Format
  bytes?: number
  /** How much of the page address the image request may tell. */
  policy: string
  /** Present when only the page can read the image. */
  blob?: Blob
}

const known = new Map<string, Promise<Source | null>>()

/** The original format and weight. Null when neither the extension nor the page can read the image. */
export function inspect(url: string, el: Element): Promise<Source | null> {
  let source = known.get(url)
  if (!source) {
    source = read(url, policyOf(el))
    known.set(url, source)
    source.then(
      (found) => found ?? known.delete(url),
      () => known.delete(url),
    )
  }
  return source
}

const policyOf = (el: Element) => (el as HTMLImageElement).referrerPolicy || [...document.querySelectorAll<HTMLMetaElement>('meta[name=referrer i]')].at(-1)?.content.toLowerCase() || ''

async function read(url: string, policy: string): Promise<Source | null> {
  if (!url.startsWith('blob:')) {
    const reply = await send({ op: 'head', url, policy })
    if (reply.ok) return { url, policy, fmt: reply.fmt!, bytes: reply.bytes! }
  }
  return readFromPage({ url, policy })
}

/** Reaches what the extension cannot: images made by the page or kept in its cache. */
export async function readFromPage({ url, policy }: Pick<Source, 'url' | 'policy'>): Promise<Source | null> {
  try {
    const blob = await (await fetch(url)).blob()
    const reply = await send({ op: 'head', url: await dataUrl(blob.slice(0, 4096)), policy })
    if (!reply.ok) return null
    const source = { url, policy, fmt: reply.fmt!, bytes: blob.size, blob }
    known.set(url, Promise.resolve(source))
    return source
  } catch {
    return null
  }
}

/** The address the extension has to read. Messages carry text only. */
export const address = async ({ url, blob }: Source) => (blob ? dataUrl(blob) : url)

const dataUrl = (blob: Blob) =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(reader.result as string)
    reader.onerror = () => reject(reader.error)
    reader.readAsDataURL(blob)
  })

/** Width and height of the file. Elements report the size divided by the density when they use `srcset`. */
export async function dimensions(url: string): Promise<string> {
  const image = new Image()
  image.src = url
  await image.decode().catch(() => {})
  return image.naturalWidth ? `${image.naturalWidth} × ${image.naturalHeight}` : ''
}
