export interface Found {
  el: Element
  /** Read when it is needed: galleries change the image under the pointer. */
  url: () => string
}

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
    if (url?.()) {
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
  if (/^(?:video|canvas|iframe|embed|object)$/.test(el.localName)) return true
  const alpha = /^rgba\(.+, ([\d.]+)\)$/.exec(getComputedStyle(el).backgroundColor)
  return !alpha || Number(alpha[1]) > 0.9
}
