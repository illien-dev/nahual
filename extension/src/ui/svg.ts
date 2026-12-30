/** Browsers only let a page write an SVG on the clipboard. */
export async function copySvg(svg: string, root: ShadowRoot): Promise<boolean> {
  try {
    window.focus()
    await navigator.clipboard.write([new ClipboardItem({ 'image/svg+xml': new Blob([svg], { type: 'image/svg+xml' }) })])
    return true
  } catch {
    return throughFrame(root)
  }
}

/** Pages on HTTP have no clipboard, but a page of the extension inside them does. */
async function throughFrame(root: ShadowRoot): Promise<boolean> {
  const focused = document.activeElement as HTMLElement | null
  const frame = document.createElement('iframe')
  // The address the browser compares against is not the one in `src`, so the origin cannot be named.
  frame.allow = 'clipboard-write *'
  frame.src = chrome.runtime.getURL('clip.html')
  const done = new Promise<boolean>((resolve) => {
    addEventListener('message', function listen({ source, data }) {
      if (source !== frame.contentWindow) return
      removeEventListener('message', listen)
      resolve(data === true)
    })
    setTimeout(resolve, 3000, false)
  })
  root.append(frame)
  try {
    return await done
  } finally {
    frame.remove()
    focused?.focus({ preventScroll: true })
  }
}
