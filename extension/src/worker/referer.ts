/**
 * Many sites only serve an image when the request says which page shows it, as the browser does. `fetch` cannot set
 * that header, so each request gets a temporary rule that only applies to this extension.
 */
let next = 1
/** Rules outlive the service worker when the browser ends it halfway. */
const clean = chrome.declarativeNetRequest
  .getSessionRules()
  .then((rules) => chrome.declarativeNetRequest.updateSessionRules({ removeRuleIds: rules.map((rule) => rule.id) }))

/** Images that are only given without that header: the server of the page hides it, which cannot be known. */
const silent = new Set<string>()

export async function asPage<T>(url: string, page: string | undefined, policy: string | undefined, work: () => Promise<T>): Promise<T> {
  const value = silent.has(url) ? undefined : referer(url, page, policy)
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

/** The same, and once more without the header if the image is refused. */
export async function asPageOrSilent<T>(url: string, page: string | undefined, policy: string | undefined, work: () => Promise<T>): Promise<T> {
  try {
    return await asPage(url, page, policy, work)
  } catch (error) {
    if (!/^https?:/.test(url) || !referer(url, page, policy)) throw error
    const result = await work()
    if (silent.size > 200) silent.clear()
    silent.add(url)
    return result
  }
}

/** What the browser would send, following https://w3c.github.io/webappsec-referrer-policy. */
function referer(url: string, page = '', policy = ''): string | undefined {
  if (!/^https?:/.test(url) || !/^https?:/.test(page)) return
  const [to, from] = [new URL(url), new URL(page)]
  const full = from.href.split('#')[0]
  const origin = `${from.origin}/`
  const same = to.origin === from.origin
  const exposed = from.protocol === 'https:' && to.protocol === 'http:'
  switch (policy) {
    case 'no-referrer':
    case 'never':
      return
    case 'unsafe-url':
    case 'always':
      return full
    case 'same-origin':
      return same ? full : undefined
    case 'origin':
      return origin
    case 'origin-when-cross-origin':
      return same ? full : origin
    case 'strict-origin':
      return exposed ? undefined : origin
    case 'no-referrer-when-downgrade':
      return exposed ? undefined : full
    default:
      return same ? full : exposed ? undefined : origin
  }
}
