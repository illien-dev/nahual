export interface Found {
  el: Element
  /** Read when it is needed: galleries change the image under the pointer. */
  url: () => string
}

/** Below this nobody sees it, as the other pictures of a carousel. */
const HIDDEN = 0.05
/** Above this nothing can be seen through. */
const SOLID = 0.9

/** The element that holds the button. */
export const HOST_TAG = 'nahual-ui'

/** Elements under a point from top to bottom, also inside open shadow roots. */
function* stack(x: number, y: number, root: DocumentOrShadowRoot = document, seen = new Set<Element>()): Generator<Element> {
  for (const el of root.elementsFromPoint(x, y)) {
    if (seen.has(el)) continue
    seen.add(el)
    if (el.shadowRoot) yield* stack(x, y, el.shadowRoot, seen)
    yield el
  }
}

const background = (el: Element) => /url\("(.+?)"\)/.exec(getComputedStyle(el).backgroundImage)?.[1] ?? ''

/** The image a person sees at a point, or `HOST_TAG` over our own button. */
export function find(x: number, y: number, min: number): Found | typeof HOST_TAG | undefined {
  for (const el of stack(x, y)) {
    if (el.localName === HOST_TAG) return HOST_TAG
    if (el === document.body || el === document.documentElement) return
    const url = source(el)
    if (url?.() && opacity(el) > HIDDEN) {
      const { width, height } = el.getBoundingClientRect()
      if (Math.min(width, height) >= min) return { el, url }
    }
    if (isOpaque(el)) return
  }
}

function source(el: Element): (() => string) | undefined {
  if (el instanceof HTMLImageElement) return el.complete && !el.naturalWidth ? undefined : () => el.currentSrc || el.src
  if (el instanceof HTMLInputElement && el.type === 'image') return () => el.src
  return () => background(el)
}

/** Whether nothing below can be seen, as under a menu or a video. */
function isOpaque(el: Element): boolean {
  const media = /^(?:video|canvas|iframe|embed|object)$/.test(el.localName)
  // The last number of `rgba(0, 0, 0, 0.4)` and of `oklab(0 0 0 / 0.4)`. Without it, the color is solid.
  const alpha = media ? 1 : Number(/(?:^rgba.+,|\/) ?([\d.e-]+)\)$/.exec(getComputedStyle(el).backgroundColor)?.[1] ?? 1)
  return alpha > SOLID && alpha * opacity(el) > SOLID
}

/** What is left of an element after its own opacity and the one of everything around it. */
function opacity(el: Element | null): number {
  let left = 1
  for (; el && left > HIDDEN; el = el.parentElement ?? ((el.getRootNode() as ShadowRoot).host || null)) left *= Number(getComputedStyle(el).opacity)
  return left
}
