/**
 * Many sites only serve an image when the request says which page shows it, as the browser does. `fetch` cannot set
 * that header, so each request gets a temporary rule that only applies to this extension.
 */
let next = 1
/** Rules outlive the service worker when the browser ends it halfway. */
const clean = chrome.declarativeNetRequest
  .getSessionRules()
  .then((rules) => chrome.declarativeNetRequest.updateSessionRules({ removeRuleIds: rules.map((rule) => rule.id) }))

export async function asPage<T>(url: string, page: string | undefined, work: () => Promise<T>): Promise<T> {
  const value = referer(url, page)
  if (!value) return work()
  await clean
  const id = next++
  const rule = {
    id,
    action: { type: 'modifyHeaders', requestHeaders: [{ header: 'referer', operation: 'set', value }] },
    condition: { initiatorDomains: [chrome.runtime.id], urlFilter: `|${new URL(url).href.split('#')[0]}|`, resourceTypes: ['xmlhttprequest', 'other'] },
  } as chrome.declarativeNetRequest.Rule
  await chrome.declarativeNetRequest.updateSessionRules({ addRules: [rule] })
  try {
    return await work()
  } finally {
    await chrome.declarativeNetRequest.updateSessionRules({ removeRuleIds: [id] })
  }
}

/** The browser's default policy, strict-origin-when-cross-origin. */
function referer(url: string, page = ''): string | undefined {
  if (!/^https?:/.test(url) || !/^https?:/.test(page)) return
  const [to, from] = [new URL(url), new URL(page)]
  if (from.protocol === 'https:' && to.protocol === 'http:') return
  return to.origin === from.origin ? from.href.split('#')[0] : `${from.origin}/`
}
