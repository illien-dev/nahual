import { loadSettings } from '../shared/settings.ts'

const ID = 'content'
let queue = Promise.resolve()

/** Registers the page script everywhere except on the sites that are turned off. */
export function registerContent(): Promise<void> {
  queue = queue.then(async () => {
    const script: chrome.scripting.RegisteredContentScript = {
      id: ID,
      js: ['content.js'],
      matches: ['<all_urls>'],
      excludeMatches: (await loadSettings()).off.map((host) => `*://${host}/*`),
      allFrames: true,
      matchOriginAsFallback: true,
      runAt: 'document_idle',
    }
    const exists = (await chrome.scripting.getRegisteredContentScripts({ ids: [ID] })).length > 0
    await (exists ? chrome.scripting.updateContentScripts([script]) : chrome.scripting.registerContentScripts([script]))
  })
  return queue
}

/** Tabs that were open before installing or updating would need a reload otherwise. */
export async function injectIntoOpenTabs(): Promise<void> {
  const { off } = await loadSettings()
  for (const { id, url = '' } of await chrome.tabs.query({ discarded: false })) {
    if (id === undefined || !/^https?:/.test(url) || off.includes(new URL(url).hostname)) continue
    chrome.scripting.executeScript({ target: { tabId: id, allFrames: true }, files: ['content.js'] }).catch(() => {
      // The browser protects some pages, such as its own store.
    })
  }
}
