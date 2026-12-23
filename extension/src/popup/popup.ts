import { h } from '../shared/dom.ts'
import { type Choice, COPY_FORMATS, isLossy, type Level, TARGETS } from '../shared/formats.ts'
import { logo, wake } from '../shared/logo.ts'
import { spoken } from '../shared/i18n.ts'
import { send } from '../shared/messages.ts'
import { type PageStrings, pages } from '../shared/pages.ts'
import { select } from '../shared/select.ts'
import { type Corner, loadSettings, type Settings, saveSettings } from '../shared/settings.ts'
import { slider } from '../shared/slider.ts'

type Kind = 'copy' | 'save'

const main = document.querySelector('main')!
const [[tab], shortcuts, { os }] = await Promise.all([
  chrome.tabs.query({ active: true, currentWindow: true }),
  chrome.commands.getAll(),
  chrome.runtime.getPlatformInfo(),
])
const host = /^https?:/.test(tab?.url ?? '') ? new URL(tab!.url!).hostname : ''

/** It is the same one each time, so it can change from what it was. */
const mark = logo()
let settings: Settings
let t: PageStrings

/** Draws everything again and leaves the focus on the same control. */
async function draw() {
  settings = await loadSettings()
  // It already shows its new value, and the next key would be lost if it were replaced.
  if (document.activeElement?.role === 'slider') return
  const lang = (document.documentElement.lang = spoken(settings.lang, chrome.i18n.getUILanguage()))
  t = pages[lang]
  const focused = document.activeElement?.id
  main.replaceChildren(site(), format('copy'), format('save'), position(), minimum(), language(), keys())
  wake(mark, active())
  if (focused) document.getElementById(focused)?.focus()
}

const text = (content: string, className = 'label') => h('span', { class: className }, content)
const link = (label: string, click: () => void) => h('button', { type: 'button', class: 'link', click }, label)
const show = (url: string) => {
  chrome.tabs.create({ url })
  close()
}

const active = () => !!host && !settings.off.includes(host)

function site() {
  const on = active()
  const toggle = () => saveSettings({ off: on ? [...settings.off, host] : settings.off.filter((h) => h !== host) })
  return h(
    'div',
    { class: 'row site' },
    mark,
    h('div', {}, h('strong', {}, t.active), text(host || t.noSite, 'mute')),
    h('button', { type: 'button', id: 'site', role: 'switch', 'aria-checked': String(on), 'aria-label': t.active, disabled: !host, click: toggle }),
  )
}

function format(kind: Kind) {
  const copy = kind === 'copy'
  const choice = settings[kind]
  const locked = copy && !settings.helper
  const change = (patch: Partial<Choice>) => saveSettings({ [kind]: { ...settings[kind], ...patch } })
  const install = 'install.html'
  const formats = (copy ? COPY_FORMATS : (['Original', ...TARGETS] as const)).map((fmt) => ({
    value: fmt,
    label: fmt === 'Original' ? t.sameFormat : fmt,
    ...(locked && fmt !== 'PNG' && { group: os === 'win' ? t.withHelper : t.onlyWindows, disabled: os !== 'win' }),
  }))
  const list = select({ id: `${kind}-format`, 'aria-label': copy ? t.copyFormat : t.saveFormat }, formats, choice.fmt, (fmt) =>
    locked ? show(chrome.runtime.getURL(`${install}?format=${fmt}`)) : change({ fmt }),
  )

  const group = h('div', { class: 'group' }, text(copy ? t.onCopy : t.onSave), h('div', { class: 'row fields' }, list, quality(kind, choice, change)))
  if (locked)
    group.append(
      os === 'win'
        ? h('div', { class: 'row mute' }, t.needsHelper, link(t.install, () => show(chrome.runtime.getURL(install))))
        : text(t.windowsOnly, 'mute'),
    )
  return group
}

function quality(kind: Kind, { fmt, q, png }: Choice, change: (patch: Partial<Choice>) => void) {
  const props = { id: `${kind}-quality`, 'aria-label': kind === 'copy' ? t.copyQuality : t.saveQuality }
  if (fmt === 'PNG') {
    const levels = [t.lossless, t.balanced, t.light].map((label, i) => ({ value: String(i), label }))
    return select(props, levels, String(png), (level) => change({ png: Number(level) as Level }))
  }
  if (!isLossy(fmt)) return text(fmt === 'Original' ? t.notRecompressed : t.noQuality, 'mute')
  return h('div', { class: 'quality' }, ...range(props, [10, 100, q], t.percent, (q) => change({ q })))
}

function range(props: { id: string; 'aria-label': string }, limits: readonly [number, number, number], unit: string, save: (value: number) => void) {
  const show = (value: number) => `${value}${unit}`
  const output = h('output', {}, show(limits[2]))
  const { el } = slider(props, limits, show, (value, done) => {
    output.textContent = show(value)
    if (done) save(value)
  })
  return [el, output] as const
}

function position() {
  const corners = (['tl', 'tr', 'bl', 'br'] as Corner[]).map((corner) =>
    h(
      'button',
      {
        type: 'button',
        id: corner,
        class: `tip ${corner}`,
        'aria-label': t[corner],
        'aria-pressed': String(corner === settings.corner),
        click: () => saveSettings({ corner }),
      },
      h('span'),
    ),
  )
  return h('div', { class: 'group' }, text(t.position), h('div', { class: 'corners', role: 'group', 'aria-label': t.position }, ...corners))
}

function minimum() {
  const [input, output] = range({ id: 'min', 'aria-label': t.minSize }, [16, 200, settings.min], ' px', (min) => saveSettings({ min }))
  return h('div', {}, h('div', { class: 'row label' }, t.ignore, output), input)
}

function language() {
  const automatic = `${t.automatic} (${spoken('auto', chrome.i18n.getUILanguage()) === 'es' ? t.spanish : t.english})`
  const languages = [{ value: 'auto', label: automatic }, { value: 'en', label: 'English' }, { value: 'es', label: 'Español' }] as const
  return h('div', { class: 'row language' }, text(t.language), select<Settings['lang']>({ id: 'language', 'aria-label': t.language }, [...languages], settings.lang, (lang) => saveSettings({ lang })))
}

function keys() {
  const row = (name: Kind, label: string) => {
    const shortcut = shortcuts.find((c) => c.name === name)?.shortcut
    const keys = shortcut ? shortcut.split('+').map((key) => h('kbd', {}, key)) : [text(t.noShortcut, 'mute')]
    return h('span', {}, ...keys, label)
  }
  return h(
    'div',
    { class: 'row keys' },
    row('copy', t.copy),
    row('save', t.save),
    link(t.shortcuts, () => show('chrome://extensions/shortcuts')),
  )
}

await draw()
chrome.storage.onChanged.addListener(draw)
send({ op: 'helper' })
