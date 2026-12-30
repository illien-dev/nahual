import type { Format } from '../shared/formats.ts'
import { HOST } from '../shared/name.ts'
import { loadSettings, saveSettings } from '../shared/settings.ts'

type Answer = { ok: boolean; error?: string; version?: string }

/** Bytes per message. A multiple of 3, so every piece is valid base64 on its own. */
const CHUNK = 3 << 20

/** Starts the helper, sends the messages in order and waits for its only answer. */
async function talk(messages: AsyncIterable<object> | Iterable<object>): Promise<Answer> {
  const port = chrome.runtime.connectNative(HOST)
  try {
    const answer = new Promise<Answer>((resolve, reject) => {
      port.onMessage.addListener(resolve)
      port.onDisconnect.addListener(() => reject(new Error(chrome.runtime.lastError?.message)))
    })
    answer.catch(() => {})
    for await (const message of messages) port.postMessage(message)
    return await answer
  } finally {
    port.disconnect()
  }
}

/**
 * Whether the helper is installed. Finding it for the first time makes the original format the default when copying;
 * losing it brings PNG back, the only format that still can be copied.
 */
export async function checkHelper(): Promise<boolean> {
  const present = await talk([{ op: 'hello' }]).then(
    (answer) => answer.ok,
    () => false,
  )
  const { helper, copy } = await loadSettings()
  if (present !== helper) await saveSettings({ helper: present, copy: { ...copy, fmt: present ? 'Original' : 'PNG' } })
  return present
}

/** Puts the image on the clipboard as a file. */
export async function copyFile(file: Blob, name: string, fmt: Format): Promise<boolean> {
  async function* messages() {
    yield { op: 'begin', name, fmt, size: file.size }
    for (let at = 0; at < file.size; at += CHUNK) yield { op: 'data', b64: (await file.slice(at, at + CHUNK).bytes()).toBase64() }
    yield { op: 'end' }
  }
  try {
    return (await talk(messages())).ok
  } catch {
    await checkHelper()
    return false
  }
}
