import { type Choice, type Format, isLossy, type Level, TARGETS } from '../shared/formats.ts'
import { compareText, type Strings, sizeText } from '../shared/i18n.ts'
import { logo } from '../shared/logo.ts'
import { type Reply, send } from '../shared/messages.ts'
import { type Settings, saveSettings } from '../shared/settings.ts'
import { h, icon } from '../shared/dom.ts'
import { slider } from '../shared/slider.ts'
import { address, dimensions, type Source } from './source.ts'

const SETTLE = 150

export interface PanelContext {
  source: Source
  settings: Settings
  t: Strings
  view: [number, number]
  /** Runs an action; the button shows how it goes. */
  act(op: 'copy' | 'save', choice: Choice, picked: boolean): void
}

export function createPanel({ source, settings, t, view, act }: PanelContext): HTMLElement {
  const original = source.fmt
  const start = settings.helper ? settings.copy : settings.save
  const choice = { ...start, fmt: start.fmt === 'Original' ? original : start.fmt } as Choice & { fmt: Format }
  let picked = false
  let round = 0
  let timer = 0

  const meta = h('span')
  const formats = h('div', { class: 'formats', role: 'group', 'aria-label': t.format })
  const levels = h('div', { class: 'levels', role: 'group', 'aria-label': t.quality })
  const percent = h('output')
  const quality = slider(
    { 'aria-label': t.quality },
    [10, 100, choice.q],
    (q) => `${q}${t.percent}`,
    (q) => {
      choice.q = q
      picked = true
      update()
    },
  )
  const lossy = h('div', {}, h('div', { class: 'quality' }, t.quality, percent), quality.el)
  const size = h('p', { class: 'size', 'aria-live': 'polite' }, t.measuring)
  const note = h('p', { class: 'note' })
  const keep = h('button', { type: 'button', class: 'keep', role: 'checkbox', 'aria-checked': 'false', click: () => (keep.ariaChecked = String(!kept())) }, h('span', { class: 'box' }, icon('check')), t.keep)
  const kept = () => keep.ariaChecked === 'true'
  const primary = h('button', { type: 'button' })
  const secondary = h('button', { type: 'button' })

  const originalSize = source.bytes ? sizeText(source.bytes, t) : ''
  meta.textContent = originalSize
  // An SVG has no pixels of its own.
  if (original !== 'SVG') dimensions(source.url).then((text) => (meta.textContent = [text, originalSize].filter(Boolean).join(' · ')))

  for (const fmt of original === 'SVG' ? (['SVG', ...TARGETS] as const) : TARGETS) {
    const button = h('button', { type: 'button', class: fmt === 'SVG' ? 'wide' : '', click: () => pick(fmt) }, fmt)
    if (fmt === original) button.append(h('small', {}, t.original.toLowerCase()))
    formats.append(button)
  }
  for (const [level, name] of [t.lossless, t.balanced, t.light].entries())
    levels.append(
      h(
        'button',
        {
          type: 'button',
          click: () => {
            choice.png = level as Level
            update()
          },
        },
        name,
      ),
    )
  const canCopy = () => settings.helper || choice.fmt === 'PNG' || choice.fmt === 'SVG'
  const png = (): Choice => ({ ...settings.copy, fmt: 'PNG' })

  function pick(fmt: Format) {
    choice.fmt = fmt
    picked = false
    choice.q = fmt === original ? 100 : (isLossy(start.fmt) ? start : settings.save).q
    update()
  }

  function run(op: 'copy' | 'save', wanted: Choice, byHand: boolean) {
    if (kept()) {
      // 100 stands for the untouched original here. As a default it would only make other images heavier.
      const chosen: Choice = { ...choice, fmt: choice.fmt === 'SVG' ? 'Original' : choice.fmt, q: picked ? choice.q : settings.save.q }
      saveSettings({ save: chosen, ...(settings.helper || chosen.fmt === 'PNG' ? { copy: chosen } : {}) })
    }
    act(op, wanted, byHand)
  }
  primary.addEventListener('click', () => run(canCopy() ? 'copy' : 'save', choice, picked))
  secondary.addEventListener('click', () => (canCopy() ? run('save', choice, picked) : run('copy', png(), false)))

  function press(group: HTMLElement, on: (index: number) => boolean) {
    for (const [i, button] of [...group.children].entries()) button.ariaPressed = String(on(i))
  }

  function update() {
    const { fmt, q } = choice
    const intact = fmt === original && fmt !== 'PNG' && !(picked && isLossy(fmt) && q < 100)
    press(formats, (i) => formats.children[i]!.firstChild!.textContent === fmt)
    press(levels, (i) => i === choice.png)
    levels.hidden = fmt !== 'PNG'
    lossy.hidden = !isLossy(fmt)
    quality.set(q)
    percent.textContent = `${q}${t.percent}`
    primary.textContent = `${canCopy() ? t.copy : t.save} ${fmt}`
    secondary.textContent = canCopy() ? t.save : `${t.copyAs} PNG`
    explain(intact ? t.noteIntact : fmt === 'GIF' ? t.noteGif : fmt === 'ICO' ? t.noteIco : '')
    if (intact && source.bytes) show({ ok: true, bytes: source.bytes })
    measure(intact && source.bytes !== undefined)
  }

  function explain(text: string) {
    note.textContent = text
    note.hidden = !text
  }

  function measure(settled: boolean) {
    clearTimeout(timer)
    const mine = ++round
    if (settled) return
    size.classList.add('measuring')
    timer = setTimeout(async () => {
      const reply = await send({ op: 'size', url: await address(source), name: source.url, policy: source.policy, choice, picked, view })
      if (mine === round && !(!reply.ok && reply.error === 'stopped')) show(reply)
    }, SETTLE)
  }

  function show(reply: Reply) {
    size.classList.remove('measuring')
    if (!reply.ok) return size.replaceChildren(reply.error === 'size' ? t.tooLarge : t.saveFailed)
    size.replaceChildren(h('strong', {}, sizeText(reply.bytes!, t)), source.bytes ? compareText(reply.bytes! / source.bytes, t) : '')
    if (reply.white) explain(t.noteAlpha)
  }

  if (start.fmt === 'Original' || choice.fmt === original) choice.q = 100
  const panel = h(
    'section',
    { class: 'panel', 'aria-label': t.panel },
    h('div', { class: 'head' }, logo(), h('span', {}, `${t.original} `, h('strong', {}, original)), meta),
    formats,
    levels,
    lossy,
    size,
    note,
    keep,
    h('div', { class: 'actions' }, primary, secondary),
  )
  update()
  return panel
}
