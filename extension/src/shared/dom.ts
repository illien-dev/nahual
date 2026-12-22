type Props = Record<string, string | boolean | ((event: Event) => void)>

/** Builds an element. Attributes and text only: page policies can forbid parsing HTML. */
export function h<K extends keyof HTMLElementTagNameMap>(tag: K, props: Props = {}, ...children: (Node | string)[]): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag)
  for (const [key, value] of Object.entries(props)) {
    if (typeof value === 'function') el.addEventListener(key, value)
    else if (typeof value === 'boolean') el.toggleAttribute(key, value)
    else el.setAttribute(key, value)
  }
  el.append(...children)
  return el
}

const ICONS = {
  copy: [1.6, 'M9.5 7h5A2.5 2.5 0 0 1 17 9.5v5a2.5 2.5 0 0 1-2.5 2.5h-5A2.5 2.5 0 0 1 7 14.5v-5A2.5 2.5 0 0 1 9.5 7ZM13 4.6A2 2 0 0 0 11.2 3.5H5.5a2 2 0 0 0-2 2v5.7A2 2 0 0 0 4.6 13'],
  save: [1.6, 'M10 3.5v9M6.4 9.2 10 12.8l3.6-3.6M4 16.5h12'],
  check: [2, 'm4.5 10.5 3.6 3.6 7.4-8'],
  warn: [1.8, 'M10 3a7 7 0 1 1 0 14 7 7 0 0 1 0-14ZM10 6.4v4.2M10 13.6v.01'],
  busy: [2, 'M10 3a7 7 0 0 1 7 7'],
  more: [1.9, 'm5 7.7 5 4.8 5-4.8'],
} as const

const SVG = 'http://www.w3.org/2000/svg'

export function icon(name: keyof typeof ICONS): SVGElement {
  const [width, d] = ICONS[name]
  const svg = document.createElementNS(SVG, 'svg')
  const attributes = { class: `icon-${name}`, viewBox: '0 0 20 20', fill: 'none', stroke: 'currentColor', 'stroke-width': width, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': true }
  for (const [key, value] of Object.entries(attributes)) svg.setAttribute(key, String(value))
  svg.append(document.createElementNS(SVG, 'path'))
  svg.firstElementChild!.setAttribute('d', d)
  return svg
}
