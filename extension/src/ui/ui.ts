/** The button over the image. Loaded into a page the first time the pointer rests on one. */
import { type Found, HOST_TAG } from '../content/find.ts'
import type { Choice, Format } from '../shared/formats.ts'
import { dictionaries, spoken, type Strings } from '../shared/i18n.ts'
import { type Failure, type Reply, send } from '../shared/messages.ts'
import { h, icon } from '../shared/dom.ts'
import { createPanel } from './panel.ts'
import { type Box, place, placePanel, type Spot } from './place.ts'
import { address, inspect, readFromPage, type Source } from './source.ts'
import logo from '../shared/logo.css'
import { wake } from '../shared/logo.ts'
import palette from '../shared/palette.css'
import slider from '../shared/slider.css'
import css from './style.css'
import { copySvg } from './svg.ts'

export interface Ui {
  /** The pointer rests on an image. */
  show(found: Found): void
  /** The pointer is on the button itself. */
  stay(): void
  leave(): void
  act(op: Op, found?: Found): void
  /** The settings changed. */
  refresh(): void
  remove(): void
}

type Op = 'copy' | 'save'

const LEAVE = 150
const DONE = 1800
/** Quicker actions go straight to "done". */
const BUSY = 150

const shared = globalThis.nahual!
const host = document.createElement(HOST_TAG)
host.popover = 'manual'
const root = host.attachShadow({ mode: 'closed' })
const sheet = new CSSStyleSheet()
sheet.replaceSync(palette + css + slider + logo)
root.adoptedStyleSheets = [sheet]

let t: Strings
let current: Found | undefined
let url = ''
let source: Source | null | undefined
let spot: Spot
/** `idle` can be left; a result stays for a moment. */
let state: 'idle' | 'busy' | 'result' = 'idle'
let panel: HTMLElement | undefined
/** The arrow was pressed before the format was known. */
let early = false
let leaving = 0
let ending = 0
let watching: AbortController | undefined

const pill = h('div', { class: 'pill' })
const chip = h('span', { class: 'chip' })
const bar = h('div', { class: 'bar' }, pill, chip)
root.append(bar)

// The page must not take a click on the button as its own, nor lose the focus to it.
for (const type of ['pointerdown', 'pointerup', 'mousedown', 'mouseup', 'click', 'dblclick', 'auxclick', 'contextmenu', 'keydown', 'keyup', 'keypress', 'input', 'change', 'focusin', 'wheel', 'touchstart'])
  host.addEventListener(type, (event) => event.stopPropagation())
root.addEventListener('mousedown', (event) => event.preventDefault())

function show(found: Found) {
  clearTimeout(leaving)
  leaving = 0
  if (panel) return
  const same = found.el === current?.el
  if (same && found.url() === url) {
    if (state === 'idle') position()
    return
  }
  if (same && state !== 'idle') return
  open(found)
}

function open(found: Found) {
  closePanel()
  clearTimeout(ending)
  current = found
  url = found.url()
  source = undefined
  early = false
  state = 'idle'
  t = dictionaries[spoken(shared.settings.lang, chrome.i18n.getUILanguage())]
  watching?.abort()
  watching = new AbortController()
  const { signal } = watching
  found.el.addEventListener('load', () => current === found && show(found), { signal })
  addEventListener('scroll', (event) => event.target !== host && hide(), { capture: true, passive: true, signal })
  addEventListener('resize', hide, { signal })
  addEventListener('keydown', onKey, { capture: true, signal })
  addEventListener('pointerdown', (event) => panel && !event.composedPath().includes(host) && closePanel(), { capture: true, signal })

  drawButtons()
  attach(found.el)
  position()
  learn(found)
}

/** Dialogs disable everything outside them, so the button goes inside. */
function attach(el: Element) {
  let parent: Element = document.documentElement
  for (let node: Node | null = el; node; node = node.parentNode ?? (node as ShadowRoot).host ?? null)
    if (node instanceof HTMLDialogElement && node.open) {
      parent = node
      break
    }
  if (host.parentNode !== parent) parent.append(host)
  if (!host.matches(':popover-open')) host.showPopover()
}

async function learn(found: Found) {
  const asked = url
  const result = await inspect(asked, found.el).catch(() => null)
  if (current !== found || url !== asked) return
  source = result
  if (state !== 'idle') return
  if (source) {
    drawButtons()
    position()
    if (early) togglePanel()
  } else blocked(found, asked)
}

const known = (fmt: Choice['fmt']) => (fmt === 'Original' ? (source?.fmt ?? t.original) : fmt)

function drawButtons() {
  const { copy, save } = shared.settings
  const action = (op: Op, choice: Choice, label: string) =>
    h('button', { type: 'button', class: op, 'aria-label': label, click: () => act(op) }, icon(op), known(choice.fmt))
  pill.className = 'pill'
  pill.replaceChildren(
    action('copy', copy, `${t.copyAs} ${known(copy.fmt)}`),
    action('save', save, `${t.saveAs} ${known(save.fmt)}`),
    h('button', { type: 'button', class: 'more', 'aria-label': t.more, 'aria-expanded': String(!!panel), click: togglePanel }, icon('more')),
  )
  chip.hidden = !source
  if (source) chip.replaceChildren(`${t.original} `, h('strong', {}, source.fmt))
}

/** The part of the element that can be seen, without what its containers and the window cut. */
function visible(el: Element): Box {
  let { left, top, right, bottom } = el.getBoundingClientRect()
  const cut = (box: Box) => {
    left = Math.max(left, box.left)
    top = Math.max(top, box.top)
    right = Math.min(right, box.right)
    bottom = Math.min(bottom, box.bottom)
  }
  for (let parent = el.parentElement; parent && parent !== document.body; parent = parent.parentElement)
    if (getComputedStyle(parent).overflow !== 'visible') cut(parent.getBoundingClientRect())
  cut({ left: 0, top: 0, right: innerWidth, bottom: innerHeight })
  return { left, top, right, bottom }
}

function position() {
  if (!current?.el.isConnected) return hide()
  bar.className = 'bar'
  const full = pill.offsetWidth
  const save = pill.querySelector<HTMLElement>('.save')?.offsetWidth ?? 0
  spot = place(visible(current.el), { w: innerWidth, h: innerHeight }, shared.settings.corner, full, full - save)
  bar.classList.add(spot.layout, spot.x, spot.y)
  for (const side of ['left', 'right', 'top', 'bottom'] as const)
    bar.style[side] = side === spot.x ? `${spot.dx}px` : side === spot.y ? `${spot.dy}px` : 'auto'
}

function togglePanel() {
  if (panel) return closePanel()
  early = !source && !early
  if (!source || !current) return
  const found = current
  panel = createPanel({ source, settings: shared.settings, t, view: view(found.el), act: (op, choice, picked) => act(op, found, choice, picked) })
  root.append(panel)
  pill.querySelector('.more')!.ariaExpanded = 'true'
  // Leaves room for a note that may appear.
  const size = { w: panel.offsetWidth, h: panel.offsetHeight + 26 }
  const { left, y, dy, max } = placePanel(bar.getBoundingClientRect(), { w: innerWidth, h: innerHeight }, spot.x, size)
  panel.style.left = `${left}px`
  panel.style[y] = `${dy}px`
  panel.style.maxHeight = `${max}px`
  wake(panel.querySelector('.logo')!)
}

/** An action ends what the panel was measuring by itself, or uses it. */
function closePanel(stop = true) {
  if (!panel) return
  panel.remove()
  panel = undefined
  const more = pill.querySelector('.more')
  if (more) more.ariaExpanded = 'false'
  if (stop) send({ op: 'stop' }).catch(() => {})
}

function onKey(event: KeyboardEvent) {
  if (event.key !== 'Escape' || !panel) return
  event.preventDefault()
  event.stopImmediatePropagation()
  closePanel()
}

const view = (el: Element): [number, number] => {
  const { width, height } = el.getBoundingClientRect()
  return [Math.round(width * devicePixelRatio), Math.round(height * devicePixelRatio)]
}

function message(kind: '' | 'done' | 'error', text: string, button?: [string, () => void]) {
  const symbol = kind === 'done' ? 'check' : kind === 'error' ? 'warn' : 'busy'
  pill.className = `pill ${kind}`
  pill.replaceChildren(h('span', { class: 'message', role: kind === 'error' ? 'alert' : 'status' }, icon(symbol), text))
  if (button) pill.append(h('button', { type: 'button', click: button[1] }, button[0]))
  chip.hidden = true
}

/** Shows how an action ended. A failure is shown even if the pointer went to another image meanwhile. */
function finish(found: Found, kind: 'done' | 'error', text: string, button?: [string, () => void]) {
  if (current !== found) {
    if (kind === 'done' || panel || !found.el.isConnected) return
    open(found)
  }
  closePanel()
  state = 'result'
  message(kind, text, button)
  position()
  clearTimeout(ending)
  ending = setTimeout(
    () => {
      if (leaving) return hide()
      state = 'idle'
      if (current) open({ ...current })
    },
    kind === 'done' ? DONE : 2 * DONE,
  )
}

function blocked(found: Found, address: string) {
  finish(found, 'error', t.blocked, [t.open, () => (send({ op: 'open', url: address }).catch(() => {}), hide())])
}

async function act(op: Op, found = current, choice: Choice = shared.settings[op], picked = false) {
  // The extension was updated or removed: this button can no longer do anything.
  if (!chrome.runtime?.id) return shared.ui?.remove()
  if (!found) return
  if (found.el !== current?.el || found.url() !== url) open(found)
  const target = current!
  const asked = url
  // The pointer may go to another image at any moment. From here on, what is on screen can belong to that one.
  const here = () => current === target && url === asked
  state = 'busy'
  closePanel(false)
  const image = source ?? (await inspect(asked, target.el).catch(() => null))
  if (!image) return blocked(target, asked)
  const fmt: Format = choice.fmt === 'Original' ? image.fmt : choice.fmt
  const busy = setTimeout(() => {
    if (!here() || state !== 'busy') return
    message('', `${op === 'copy' ? t.copying : t.saving} ${fmt}`)
    position()
  }, BUSY)
  const again = () => act(op, target, choice, picked)
  const reply = await request(op, image, choice, picked, view(target.el))
  clearTimeout(busy)
  if (reply.ok) return finish(target, 'done', `${op === 'copy' ? t.copied : t.saved} ${reply.fmt}`)
  if (reply.error === 'stopped') return here() && open({ ...target })
  if (reply.error === 'fetch' || reply.error === 'type') return blocked(target, asked)
  const reasons: Partial<Record<Failure, string>> = { size: t.tooLarge, helper: t.noHelper }
  finish(target, 'error', reasons[reply.error] ?? (op === 'copy' ? t.copyFailed : t.saveFailed), reply.error === 'size' ? undefined : [t.retry, again])
}

async function request(op: Op, image: Source, choice: Choice, picked: boolean, view: [number, number]): Promise<Reply> {
  try {
    const reply = await send({ op, url: await address(image), name: image.url, policy: image.policy, choice, picked, view })
    if (reply.ok && reply.svg && !(await copySvg(reply.svg, root))) return { ok: false, error: 'clipboard' }
    if (reply.ok || image.blob || (reply.error !== 'fetch' && reply.error !== 'type')) return reply
    const local = await readFromPage(image)
    return local ? await request(op, local, choice, picked, view) : reply
  } catch {
    return { ok: false, error: op === 'copy' ? 'clipboard' : 'download' }
  }
}

function hide() {
  clearTimeout(leaving)
  clearTimeout(ending)
  leaving = 0
  closePanel()
  watching?.abort()
  current = undefined
  state = 'idle'
  if (host.isConnected) host.hidePopover()
}

shared.ui = {
  show,
  stay() {
    clearTimeout(leaving)
    leaving = 0
  },
  leave() {
    if (!current || leaving || panel) return
    leaving = setTimeout(() => {
      // A result or a long conversion stays until it ends.
      if (state === 'idle') hide()
    }, LEAVE)
  },
  act: (op, found) => void act(op, found),
  refresh() {
    if (current && state === 'idle' && !panel) open({ ...current })
  },
  remove() {
    watching?.abort()
    clearTimeout(leaving)
    clearTimeout(ending)
    current = undefined
    host.remove()
  },
}
