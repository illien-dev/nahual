import type { Corner } from '../shared/settings.ts'

export interface Box {
  left: number
  top: number
  right: number
  bottom: number
}
type View = { w: number; h: number }

export interface Spot {
  /** The format of the original beside the button, below it, or a short button outside the image. */
  layout: 'row' | 'column' | 'short'
  /** The sides `dx` and `dy` are measured from, so the button can grow without moving its corner. */
  x: 'left' | 'right'
  dx: number
  y: 'top' | 'bottom'
  dy: number
}

const BUTTON = 44
const CHIP = { w: 118, h: 30 }
const GAP = 8
const MARGIN = 12

const clamp = (value: number, max: number) => Math.max(0, Math.min(value, max))

/** `image` is the visible part; `pill` and `short` are the widths of the two versions of the button. */
export function place(image: Box, view: View, corner: Corner, pill: number, short: number): Spot {
  const w = image.right - image.left - 2 * MARGIN
  const h = image.bottom - image.top - 2 * MARGIN
  const column = BUTTON + GAP + CHIP.h
  const row = w >= pill + GAP + CHIP.w && h >= BUTTON
  if (row || (w >= pill && h >= column)) {
    const [y, x] = [corner[0] === 't' ? 'top' : 'bottom', corner[1] === 'l' ? 'left' : 'right'] as const
    return {
      layout: row ? 'row' : 'column',
      x,
      dx: x === 'left' ? image.left + MARGIN : view.w - image.right + MARGIN,
      y,
      dy: y === 'top' ? image.top + MARGIN : view.h - image.bottom + MARGIN,
    }
  }

  const width = Math.max(short, CHIP.w)
  const beside = { layout: 'short', y: 'top', dy: clamp(image.top, view.h - column - GAP) } as const
  if (image.right + GAP + width <= view.w) return { ...beside, x: 'left', dx: image.right + GAP }
  if (image.left - GAP - width >= 0) return { ...beside, x: 'right', dx: view.w - image.left + GAP }
  const dx = clamp(image.left, view.w - width)
  if (image.bottom + GAP + column <= view.h) return { layout: 'short', x: 'left', dx, y: 'top', dy: image.bottom + GAP }
  if (image.top - GAP - column >= 0) return { layout: 'short', x: 'left', dx, y: 'bottom', dy: view.h - image.top + GAP }
  return { layout: 'short', x: 'left', dx: clamp(image.left + MARGIN, view.w - width), y: 'top', dy: clamp(image.top + MARGIN, view.h - column - GAP) }
}

/** Below the button, above it or, in a small window, over it. */
export function placePanel(bar: Box, view: View, side: 'left' | 'right', size: View): { left: number; y: 'top' | 'bottom'; dy: number; max: number } {
  const start = side === 'left' ? bar.left : bar.right - size.w
  const left = Math.max(GAP, Math.min(start, view.w - size.w - GAP))
  const below = view.h - bar.bottom - 2 * GAP
  const above = bar.top - 2 * GAP
  if (size.h <= below) return { left, y: 'top', dy: bar.bottom + GAP, max: below }
  if (size.h <= above) return { left, y: 'bottom', dy: view.h - bar.top + GAP, max: above }
  return { left, y: 'bottom', dy: GAP, max: view.h - 2 * GAP }
}
