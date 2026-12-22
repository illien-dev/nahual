/**
 * Copies an SVG for pages that cannot use the clipboard, such as those on HTTP. The text comes from the service worker,
 * only once and only after the person asked to copy it, so a site that embeds this page gets nothing.
 */
import { send } from '../shared/messages.ts'

async function copy(): Promise<boolean> {
  const reply = await send({ op: 'svg' })
  if (!reply.ok || !reply.svg) return false
  window.focus()
  await navigator.clipboard.write([new ClipboardItem({ 'image/svg+xml': new Blob([reply.svg], { type: 'image/svg+xml' }) })])
  return true
}

copy()
  .catch(() => false)
  .then((ok) => parent.postMessage(ok, '*'))
