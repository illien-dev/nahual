import { h } from './dom.ts'

export interface Slider {
  el: HTMLElement
  set(value: number): void
}

/** `changed` gets every value on the way, and `done` when the person lets it go. */
export function slider(
  props: { id?: string; 'aria-label': string },
  [min, max, start]: readonly [number, number, number],
  text: (value: number) => string,
  changed: (value: number, done: boolean) => void,
): Slider {
  let value = start
  let moved = false
  const el = h('div', { ...props, class: 'slider', role: 'slider', tabindex: '0', 'aria-valuemin': String(min), 'aria-valuemax': String(max) })

  function set(to: number) {
    value = Math.round(Math.min(max, Math.max(min, to)))
    el.style.setProperty('--at', String((value - min) / (max - min)))
    el.ariaValueNow = String(value)
    el.ariaValueText = text(value)
  }
  function move(to: number) {
    const before = value
    set(to)
    if (value === before) return
    moved = true
    changed(value, false)
  }
  function release() {
    if (moved) changed(value, true)
    moved = false
  }
  /** The middle of the thumb, 20 px wide, goes to the pointer. */
  function follow({ clientX }: PointerEvent) {
    const { left, width } = el.getBoundingClientRect()
    move(min + ((clientX - left - 10) / (width - 20)) * (max - min))
  }

  el.addEventListener('pointerdown', (event) => {
    if (event.button) return
    el.setPointerCapture(event.pointerId)
    el.focus({ preventScroll: true })
    follow(event)
  })
  el.addEventListener('pointermove', (event) => el.hasPointerCapture(event.pointerId) && follow(event))
  el.addEventListener('lostpointercapture', release)
  el.addEventListener('keydown', (event) => {
    const step = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1, PageUp: 10, PageDown: -10, Home: min - max, End: max - min }[event.key]
    if (!step || event.ctrlKey || event.metaKey || event.altKey) return
    event.preventDefault()
    move(value + step)
  })
  // Not on each repetition of a key: synced settings accept a limited number of writes.
  el.addEventListener('keyup', release)
  el.addEventListener('blur', release)
  set(start)
  return { el, set }
}
