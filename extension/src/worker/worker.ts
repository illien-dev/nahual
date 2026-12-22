/** Coordinates: recognizes formats, writes to the clipboard, saves and talks to the helper. It never encodes. */
import type { EngineReply } from '../engine/protocol.ts'
import { fetchImage } from '../shared/fetch.ts'
import { fileName } from '../shared/filename.ts'
import type { Failure, Reply, Request } from '../shared/messages.ts'
import { loadSettings } from '../shared/settings.ts'
import { sniff } from '../shared/sniff.ts'
import { copyPng } from './clipboard.ts'
import { engine, stop } from './engine-client.ts'
import { head } from './head.ts'
import { checkHelper, copyFile } from './helper.ts'
import { asPage } from './referer.ts'
import { injectIntoOpenTabs, registerContent } from './sites.ts'

type Sender = chrome.runtime.MessageSender
type Action = Extract<Request, { op: 'size' | 'copy' | 'save' }>

chrome.runtime.onInstalled.addListener(async () => {
  await registerContent()
  await injectIntoOpenTabs()
})
chrome.storage.onChanged.addListener((changes) => {
  // Tabs that get it back need the script now; the others ignore a second one.
  if (changes.off) registerContent().then(injectIntoOpenTabs)
})
chrome.commands.onCommand.addListener((op, tab) => {
  if (tab?.id !== undefined) chrome.tabs.sendMessage(tab.id, { op }).catch(() => {})
})
chrome.runtime.onMessage.addListener((request: Request, sender, reply: (reply: Reply) => void) => {
  handle(request, sender).then(reply, () => reply(failed('fetch')))
  return true
})

/** The SVG each tab is copying, for its clipboard frame. */
const svgs = new Map<number | undefined, string>()

const failed = (error: Failure): Reply => ({ ok: false, error })
const pageOf = ({ url, origin }: Sender) => (/^https?:/.test(url ?? '') ? url : origin)
const panelOf = ({ tab, frameId }: Sender) => `panel ${tab?.id} ${frameId}`

async function handle(request: Request, sender: Sender): Promise<Reply> {
  switch (request.op) {
    case 'ui':
      await chrome.scripting.executeScript({ target: { tabId: sender.tab!.id!, documentIds: [sender.documentId!] }, files: ['ui.js'] })
      return { ok: true }
    case 'head': {
      const found = await head(request.url, pageOf(sender), request.policy)
      return found.fmt ? { ok: true, ...found } : failed('type')
    }
    case 'size': {
      const { blob, fmt, white, error } = await make(request, sender, panelOf(sender))
      return blob ? { ok: true, fmt: fmt!, bytes: blob.size, ...(white && { white }) } : failed(error!)
    }
    case 'copy':
      return copy(request, sender)
    case 'save':
      return save(request, sender)
    case 'open':
      if (!/^https?:/.test(request.url)) return failed('fetch')
      await chrome.tabs.create({ url: request.url, ...(sender.tab && { index: sender.tab.index + 1 }) })
      return { ok: true }
    case 'stop':
      await stop(panelOf(sender))
      return { ok: true }
    case 'svg': {
      const svg = svgs.get(sender.tab?.id)
      svgs.delete(sender.tab?.id)
      return svg ? { ok: true, svg } : failed('clipboard')
    }
    case 'helper':
      return { ok: true, helper: await checkHelper() }
  }
}

/** An action also ends what the panel was measuring, unless it is the same conversion. */
const make = ({ op, url, policy, choice, picked, view }: Action, sender: Sender, group: string = crypto.randomUUID()): Promise<EngineReply> =>
  asPage(url, pageOf(sender), policy, () => engine({ url, choice, picked, view, copy: op === 'copy', group, replaces: panelOf(sender) }))

async function copy(request: Action, sender: Sender): Promise<Reply> {
  const png = await originalPng(request, sender)
  if (png) {
    await stop(panelOf(sender))
    // A damaged file is refused here although it can be seen. The engine makes a good one.
    if (await copyPng(png).then(() => true, () => false)) return { ok: true, fmt: 'PNG' }
  }
  const { blob, fmt, error } = await make(request, sender)
  if (!blob) return failed(error!)
  if (fmt === 'PNG') {
    return copyPng(blob).then(
      () => ({ ok: true, fmt }),
      () => failed('clipboard'),
    )
  }
  // Only a page can write an SVG on the clipboard, so without the helper the page does it.
  if (fmt === 'SVG' && !(await loadSettings()).helper) {
    const svg = await blob.text()
    svgs.set(sender.tab?.id, svg)
    return { ok: true, fmt, svg }
  }
  return (await copyFile(blob, fileName(request.name, fmt!), fmt!)) ? { ok: true, fmt: fmt! } : failed('helper')
}

/** The clipboard receives pixels, so a PNG that has to be copied as it is needs no engine. */
async function originalPng({ url, policy, choice }: Action, sender: Sender): Promise<Blob | undefined> {
  if (choice.fmt !== 'Original' && (choice.fmt !== 'PNG' || choice.png !== 0)) return
  const page = pageOf(sender)
  try {
    if ((await head(url, page, policy)).fmt !== 'PNG') return
    const blob = await asPage(url, page, policy, async () => (await fetchImage(url)).blob())
    if (sniff(await blob.slice(0, 16).bytes()) === 'PNG') return blob.slice(0, blob.size, 'image/png')
  } catch {
    // The engine tries again and tells what is wrong.
  }
}

async function save(request: Action, sender: Sender): Promise<Reply> {
  const { href, fmt, error } = await make(request, sender)
  if (!href) return failed(error!)
  const saveAs = (filename: string) => chrome.downloads.download({ url: href, filename })
  try {
    // Browsers have more rules for names than the ones they tell.
    const id = await saveAs(fileName(request.name, fmt!)).catch((error) => (/filename/i.test(String(error)) ? saveAs(fileName('', fmt!)) : Promise.reject(error)))
    const problem = await finished(id)
    return problem ? failed(problem) : { ok: true, fmt: fmt! }
  } catch (error) {
    return failed(/cancel/i.test(String(error)) ? 'stopped' : 'download')
  }
}

/** The browser may ask where to save each file, and the person may say no. */
function finished(id: number): Promise<Failure | undefined> {
  return new Promise((resolve) => {
    const check = async () => {
      const [item] = await chrome.downloads.search({ id })
      if (item?.state === 'in_progress') return
      chrome.downloads.onChanged.removeListener(check)
      resolve(item?.state !== 'interrupted' ? undefined : /^USER_/.test(item.error ?? '') ? 'stopped' : 'download')
    }
    chrome.downloads.onChanged.addListener(check)
    check()
  })
}
