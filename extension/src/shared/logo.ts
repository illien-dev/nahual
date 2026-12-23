import { svg } from './dom.ts'

const path = (name: string, d: string) => svg('path', { class: name, d })
const eye = (name: string, cx: number) => svg('circle', { class: name, cx, cy: 140, r: 22 })

/** The logo, asleep. It is the small drawing of `brand/web/favicon.svg` in the parts that move. */
export const logo = () =>
  svg(
    'svg',
    { class: 'logo', viewBox: '-21 -21 298 298', 'aria-hidden': true },
    svg('g', { class: 'l' }, path('', 'M116 243A98 98 0 0 1 116 47Z'), eye('', 72)),
    svg(
      'g',
      { class: 'r' },
      path('', 'M140 47A98 98 0 0 1 140 243Z'),
      path('ear', 'M140 47A98 98 0 0 1 170.8 52C184.1 56.4 191 58.1 203 45.8L224.3 24A8 8 0 0 1 238 29.6V145Z'),
      eye('round', 184),
      path('slit', 'M184 108A41.6 41.6 0 0 1 184 172A41.6 41.6 0 0 1 184 108Z'),
    ),
  )

/** Changes from the shape on screen, so it is called once the logo is there. */
export function wake(logo: Element, on = true) {
  logo.getBoundingClientRect()
  logo.classList.toggle('awake', on)
}
