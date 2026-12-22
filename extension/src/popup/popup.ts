import { h } from '../shared/dom.ts'
import { type Choice, isLossy, type Level, TARGETS } from '../shared/formats.ts'
import { dictionaries, type Strings, strings } from '../shared/i18n.ts'
import { send } from '../shared/messages.ts'
import { type Corner, loadSettings, type Settings, saveSettings } from '../shared/settings.ts'

type Kind = 'copy' | 'save'

const main = document.querySelector('main')!
const [[tab], shortcuts, { os }] = await Promise.all([
  chrome.tabs.query({ active: true, currentWindow: true }),
  chrome.commands.getAll(),
  chrome.runtime.getPlatformInfo(),
])
const host = /^https?:/.test(tab?.url ?? '') ? new URL(tab!.url!).hostname : ''

let settings: Settings
let t: Strings

/** Draws everything again and leaves the focus on the same control. */
async function draw() {
  settings = await loadSettings()
  t = strings(settings.lang, chrome.i18n.getUILanguage())
  document.documentElement.lang = t === dictionaries.es ? 'es' : 'en'
  const focused = document.activeElement?.id
  main.replaceChildren(site(), format('copy'), format('save'), position(), minimum(), language(), keys())
  if (focused) document.getElementById(focused)?.focus()
}

const text = (content: string, className = 'label') => h('span', { class: className }, content)
const link = (label: string, click: () => void) => h('button', { type: 'button', class: 'link', click }, label)
const option = (value: string, label: string, selected: boolean, disabled = false) => h('option', { value, selected, disabled }, label)
const show = (url: string) => {
  chrome.tabs.create({ url })
  close()
}

function site() {
  const on = !!host && !settings.off.includes(host)
  const toggle = () => saveSettings({ off: on ? [...settings.off, host] : settings.off.filter((h) => h !== host) })
  return h(
    'div',
    { class: 'row site' },
    h('div', {}, h('strong', {}, t.active), text(host || t.noSite, 'mute')),
    h('button', { type: 'button', id: 'site', role: 'switch', 'aria-checked': String(on), 'aria-label': t.active, disabled: !host, click: toggle }),
  )
}

function format(kind: Kind) {
  const copy = kind === 'copy'
  const choice = settings[kind]
  const locked = copy && !settings.helper
  const change = (patch: Partial<Choice>) => saveSettings({ [kind]: { ...choice, ...patch } })
  const select = h('select', { id: `${kind}-format`, 'aria-label': copy ? t.copyFormat : t.saveFormat })
  const names: Choice['fmt'][] = copy ? ['PNG', 'Original', ...TARGETS.slice(1)] : ['Original', ...TARGETS]
  for (const fmt of names) select.append(option(fmt, fmt === 'Original' ? t.sameFormat : fmt, fmt === choice.fmt, locked && fmt !== 'PNG'))
  select.addEventListener('change', () => change({ fmt: select.value as Choice['fmt'] }))

  const group = h('div', { class: 'group' }, text(copy ? t.onCopy : t.onSave), h('div', { class: 'row fields' }, select, quality(kind, choice, change)))
  if (locked)
    group.append(
      os === 'win'
        ? h('div', { class: 'row mute' }, t.needsHelper, link(t.install, () => show(chrome.runtime.getURL('install.html'))))
        : text(t.windowsOnly, 'mute'),
    )
  return group
}

function quality(kind: Kind, { fmt, q, png }: Choice, change: (patch: Partial<Choice>) => void) {
  const props = { id: `${kind}-quality`, 'aria-label': kind === 'copy' ? t.copyQuality : t.saveQuality }
  if (fmt === 'PNG') {
    const select = h('select', props, ...[t.lossless, t.balanced, t.light].map((name, i) => option(String(i), name, i === png)))
    select.addEventListener('change', () => change({ png: Number(select.value) as Level }))
    return select
  }
  if (!isLossy(fmt)) return text(fmt === 'Original' ? t.notRecompressed : t.noQuality, 'mute')
  return h('div', { class: 'quality' }, ...slider(props, [10, 100, q], t.percent, (q) => change({ q })))
}

/** Saves when it is released: synced settings accept a limited number of writes. */
function slider(props: Record<string, string>, [min, max, value]: [number, number, number], unit: string, save: (value: number) => void) {
  const input = h('input', { ...props, type: 'range', min: String(min), max: String(max), value: String(value) })
  const output = h('output', {}, `${value}${unit}`)
  input.addEventListener('input', () => (output.textContent = `${input.value}${unit}`))
  input.addEventListener('change', () => save(input.valueAsNumber))
  return [input, output] as const
}

function position() {
  const corners = (['tl', 'tr', 'bl', 'br'] as Corner[]).map((corner) =>
    h(
      'button',
      {
        type: 'button',
        id: corner,
        class: corner,
        title: t[corner],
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
  const [input, output] = slider({ id: 'min', 'aria-label': t.minSize }, [16, 200, settings.min], ' px', (min) => saveSettings({ min }))
  return h('div', {}, h('div', { class: 'row label' }, t.ignore, output), input)
}

function language() {
  const automatic = `${t.automatic} (${strings('auto', chrome.i18n.getUILanguage()) === dictionaries.es ? t.spanish : t.english})`
  const select = h('select', { id: 'language', 'aria-label': t.language })
  for (const [value, name] of [['auto', automatic], ['en', 'English'], ['es', 'Español']] as const) select.append(option(value, name, value === settings.lang))
  select.addEventListener('change', () => saveSettings({ lang: select.value as Settings['lang'] }))
  return h('div', { class: 'row language' }, text(t.language), select)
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
