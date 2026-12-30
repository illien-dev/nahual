import assert from 'node:assert/strict'
import { test } from 'node:test'
import { place, placePanel } from '../../extension/src/ui/place.ts'

const view = { w: 1000, h: 800 }
const box = (left: number, top: number, w: number, h: number) => ({ left, top, right: left + w, bottom: top + h })
const PILL = 200
const SHORT = 100

test('the button goes in the chosen corner, inside the image', () => {
  const image = box(100, 50, 600, 400)
  assert.deepEqual(place(image, view, 'tr', PILL, SHORT), { layout: 'row', x: 'right', dx: 312, y: 'top', dy: 62 })
  assert.deepEqual(place(image, view, 'tl', PILL, SHORT), { layout: 'row', x: 'left', dx: 112, y: 'top', dy: 62 })
  assert.deepEqual(place(image, view, 'br', PILL, SHORT), { layout: 'row', x: 'right', dx: 312, y: 'bottom', dy: 362 })
  assert.deepEqual(place(image, view, 'bl', PILL, SHORT), { layout: 'row', x: 'left', dx: 112, y: 'bottom', dy: 362 })
})

test('the original format goes below the button when they do not fit side by side', () => {
  assert.equal(place(box(100, 50, 240, 200), view, 'tr', PILL, SHORT).layout, 'column')
})

test('a small image gets a short button at the side with room', () => {
  assert.deepEqual(place(box(100, 50, 60, 60), view, 'tr', PILL, SHORT), { layout: 'short', x: 'left', dx: 168, y: 'top', dy: 50 })
  assert.deepEqual(place(box(930, 50, 60, 60), view, 'tr', PILL, SHORT), { layout: 'short', x: 'right', dx: 78, y: 'top', dy: 50 })
  assert.deepEqual(place(box(0, 50, 1000, 60), view, 'tr', PILL, SHORT), { layout: 'short', x: 'left', dx: 0, y: 'top', dy: 118 }, 'below')
  assert.deepEqual(place(box(0, 730, 1000, 60), view, 'tr', PILL, SHORT), { layout: 'short', x: 'left', dx: 0, y: 'bottom', dy: 78 }, 'above')
})

test('the short button never leaves the window', () => {
  assert.deepEqual(place(box(100, 770, 60, 30), view, 'tr', PILL, SHORT), { layout: 'short', x: 'left', dx: 168, y: 'top', dy: 710 })
  const tiny = place(box(0, 0, 60, 60), { w: 120, h: 100 }, 'tr', PILL, SHORT)
  assert.deepEqual([tiny.dx, tiny.dy], [2, 10])
})

test('the panel opens where it fits', () => {
  const size = { w: 328, h: 400 }
  assert.deepEqual(placePanel(box(500, 62, 200, 44), view, 'right', size), { left: 372, y: 'top', dy: 114, max: 678 })
  assert.deepEqual(placePanel(box(500, 700, 200, 44), view, 'left', size), { left: 500, y: 'bottom', dy: 108, max: 684 }, 'above, touching the button even if it grows')
  assert.equal(placePanel(box(20, 62, 200, 44), view, 'right', size).left, 8)
  assert.equal(placePanel(box(900, 62, 90, 44), view, 'left', size).left, 664)
  assert.deepEqual(placePanel(box(500, 100, 200, 44), { w: 1000, h: 300 }, 'left', size), { left: 500, y: 'bottom', dy: 8, max: 284 }, 'covers the button when there is no other room')
})
