/**
 * The only script present on every page. It remembers where the pointer is, looks for an image when it rests, and
 * asks for the button the first time there is one.
 */
import type { Command, Request } from '../shared/messages.ts'
import { loadSettings, type Settings } from '../shared/settings.ts'
import type { Ui } from '../ui/ui.ts'
import { type Found, find, HOST_TAG } from './find.ts'

export interface Shared {
  settings: Settings
  ui?: Ui
}

declare global {
  /** Shared by the scripts of this extension in the page, which cannot see it. */
  var nahual: Shared | undefined
}

const DELAY = 80

function start() {
  const shared = {} as Shared
  globalThis.nahual = shared
  const ended = new AbortController()
  let last: PointerEvent | undefined
  let timer = 0
  let ready: Promise<unknown> | undefined
  let loading: Promise<unknown> | undefined

  const later = () => (timer = setTimeout(look, DELAY))
  const over = (event: PointerEvent) => {
    if (event.pointerType === 'touch') return
    last = event
    clearTimeout(timer)
    later()
  }
  // Links often cover more than the image, so the pointer reaches it without entering another element.
  const move = (event: PointerEvent) => {
    last = event
    timer ||= later()
  }
  const leave = () => {
    last = undefined
    timer ||= later()
  }

  function stop() {
    ended.abort()
    clearTimeout(timer)
    shared.ui?.remove()
    globalThis.nahual = undefined
    // Without an id the extension is gone, and its events with it.
    if (!chrome.runtime?.id) return
    chrome.storage.onChanged.removeListener(read)
    chrome.runtime.onMessage.removeListener(act)
  }

  async function read() {
    shared.settings = await loadSettings()
    if (shared.settings.off.includes(topHost())) stop()
    else shared.ui?.refresh()
  }

  /** Reads the settings the first time and follows their changes. False when this site is turned off. */
  async function prepare(): Promise<boolean> {
    // The extension was updated or removed while this page was open.
    if (!chrome.runtime?.id) {
      stop()
      return false
    }
    if (!ready) {
      chrome.storage.onChanged.addListener(read)
      ready = read()
    }
    await ready
    return !ended.signal.aborted
  }

  const target = () => last && find(last.clientX, last.clientY, shared.settings.min)

  async function ui(): Promise<Ui | undefined> {
    loading ??= chrome.runtime.sendMessage({ op: 'ui' } satisfies Request)
    await loading
    return shared.ui
  }

  async function look() {
    timer = 0
    if (!(await prepare())) return
    const found = target()
    if (found === HOST_TAG) shared.ui?.stay()
    else if (!found) shared.ui?.leave()
    else if (shared.ui) shared.ui.show(found)
    else {
      const loaded = await ui()
      // The pointer may have gone while the button was loading.
      const now = target()
      if (typeof now === 'object') loaded?.show(now)
    }
  }

  function act(command: Command) {
    run(command.op)
  }

  async function run(op: Command['op']) {
    if (!last || !(await prepare())) return
    const found = target()
    if (found) (await ui())?.act(op, found === HOST_TAG ? undefined : found)
  }

  const options = { passive: true, capture: true, signal: ended.signal }
  addEventListener('pointerover', over, options)
  addEventListener('pointermove', move, options)
  document.documentElement.addEventListener('pointerleave', leave, { signal: ended.signal })
  chrome.runtime.onMessage.addListener(act)
}

/** The host of the page in the tab, also from inside its frames. */
function topHost(): string {
  const { ancestorOrigins, hostname } = location
  const top = ancestorOrigins[ancestorOrigins.length - 1]
  return top ? (URL.parse(top)?.hostname ?? '') : hostname
}

if (!globalThis.nahual) start()

export type { Found }
