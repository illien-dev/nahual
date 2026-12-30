import { h, icon } from '../shared/dom.ts'
import { COPY_FORMATS, type Choice } from '../shared/formats.ts'
import { spoken } from '../shared/i18n.ts'
import { logo, wake } from '../shared/logo.ts'
import { send } from '../shared/messages.ts'
import { RELEASES, SETUP } from '../shared/name.ts'
import { pages } from '../shared/pages.ts'
import { select } from '../shared/select.ts'
import { loadSettings, saveSettings } from '../shared/settings.ts'

type Download = Pick<chrome.downloads.DownloadItem, 'id' | 'state' | 'danger'>

/** Written by `extension/build.mjs`. */
declare const SETUP_SHA256: string
/** Where the last installer that was downloaded is remembered. */
const LAST = 'installer'

/** The installer of this version. It is saved only when it is the same file that was built with the extension. */
async function fetchSetup(): Promise<string> {
  const response = await fetch(`${RELEASES}/v${chrome.runtime.getManifest().version}/${SETUP}`)
  const file = await response.arrayBuffer()
  if (new Uint8Array(await crypto.subtle.digest('SHA-256', file)).toHex() !== SETUP_SHA256) throw new Error('another file')
  // Without a type the browser would save it as text.
  return URL.createObjectURL(new Blob([file], { type: 'application/x-msdownload' }))
}

const main = document.querySelector('main')!
const mark = logo()
const settings = await loadSettings()
const lang = (document.documentElement.lang = spoken(settings.lang, chrome.i18n.getUILanguage()))
const t = pages[lang]
document.title = t.installTitle

const hasHelper = async () => {
  const reply = await send({ op: 'helper' })
  return reply.ok && !!reply.helper
}

/** Shows the download until the helper answers. */
async function install() {
  const status = h('span', { class: 'mute' })
  const button = h('button', { type: 'button', class: 'primary' })
  main.replaceChildren(
    mark,
    h('h1', {}, t.pageTitle),
    h('p', { class: 'lead' }, t.pageText),
    h('div', { class: 'card' }, h('div', { class: 'file' }, h('span', { class: 'tile' }, icon('save')), h('div', {}, h('strong', {}, SETUP), status)), button),
    h('p', { class: 'wait' }, icon('busy'), t.autoUpdate),
    h('p', { class: 'mute' }, t.privacy),
  )

  let id: number | undefined
  const find = async (query: chrome.downloads.DownloadQuery) => (await chrome.downloads.search(query))[0]

  function show(item?: Download) {
    const failed = !item || item.state === 'interrupted'
    const ready = item?.state === 'complete'
    const asking = !ready && !failed && item.danger !== 'safe' && item.danger !== 'accepted'
    status.textContent = failed ? t.downloadFailed : ready ? t.downloaded : asking ? t.confirmDownload : t.downloading
    button.textContent = failed ? t.retry : t.openInstaller
    button.disabled = !failed && !ready
    // Opening fails when the file was moved or deleted.
    button.onclick = () => (ready ? chrome.downloads.open(item.id).catch(start) : start())
  }

  async function start() {
    show({ id: 0, state: 'in_progress', danger: 'safe' })
    id = await fetchSetup()
      .then((url) => chrome.downloads.download({ url, filename: SETUP }))
      .catch(() => undefined)
    if (id === undefined) return show()
    await chrome.storage.local.set({ [LAST]: { id, hash: SETUP_SHA256 } })
    show(await find({ id }))
  }

  chrome.downloads.onChanged.addListener(async (change) => {
    if (change.id === id) show(await find({ id }))
  })
  const { [LAST]: last } = await chrome.storage.local.get<{ [LAST]?: { id: number; hash: string } }>(LAST)
  const previous = last?.hash === SETUP_SHA256 ? await find({ id: last.id, state: 'complete', exists: true }) : undefined
  id = previous?.id
  await (previous ? show(previous) : start())

  while (!(await hasHelper())) await new Promise((done) => setTimeout(done, 1000))
}

async function finish() {
  let { copy } = await loadSettings()
  const change = (fmt: Choice['fmt']) => saveSettings({ copy: (copy = { ...copy, fmt }) })
  // The person chose it before having the helper.
  const wanted = new URLSearchParams(location.search).get('format') as Choice['fmt']
  if (COPY_FORMATS.includes(wanted)) await change(wanted)
  history.replaceState(null, '', location.pathname)

  const field = h('div')
  const formats = COPY_FORMATS.map((fmt) => ({ value: fmt, label: fmt === 'Original' ? t.sameFormat : fmt }))
  const draw = () => field.replaceChildren(select({ id: 'format', 'aria-label': t.onCopy }, formats, copy.fmt, (fmt) => (change(fmt), draw(), document.getElementById('format')!.focus())))
  draw()
  const close = async () => chrome.tabs.remove((await chrome.tabs.getCurrent())!.id!)
  main.replaceChildren(
    mark,
    h('h1', {}, t.pageDone),
    h(
      'div',
      { class: 'card' },
      h('label', { for: 'format' }, t.onCopy),
      field,
      h('span', { class: 'mute' }, t.changeLater),
      h('button', { type: 'button', class: 'primary', click: close }, t.closeTab),
    ),
  )
  wake(mark)
}

if (!(await hasHelper())) await install()
await finish()
