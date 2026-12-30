import type { Choice, Format } from './formats.ts'

/** From the page, the popup and the install page to the service worker. */
export type Request =
  | { op: 'ui' }
  /** `policy` is the referrer policy of the image, empty when the page says nothing. */
  | { op: 'head'; url: string; policy?: string }
  | { op: 'size' | 'copy' | 'save'; url: string; name: string; policy?: string; choice: Choice; picked: boolean; view: [number, number] }
  | { op: 'open'; url: string }
  | { op: 'stop' }
  | { op: 'helper' }
  /** From the clipboard frame: the SVG just requested in this tab. */
  | { op: 'svg' }

/** From the service worker to the page. */
export type Command = { op: 'copy' | 'save' }

export type Failure =
  | 'fetch' // the image could not be downloaded
  | 'type' // what came back is not an image
  | 'size' // too many pixels
  | 'encode'
  | 'stopped' // a newer request replaced this one
  | 'clipboard'
  | 'helper' // the helper is not there or failed
  | 'download'

export type Reply =
  /** `white` means transparent areas were filled. */
  | { ok: true; fmt?: Format | null; bytes?: number; white?: boolean; svg?: string; helper?: boolean }
  | { ok: false; error: Failure }

export const send = (request: Request): Promise<Reply> => chrome.runtime.sendMessage(request)
