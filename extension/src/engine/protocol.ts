import type { Choice, Format } from '../shared/formats.ts'
import type { Failure } from '../shared/messages.ts'

export interface RunRequest {
  id: string
  op: 'run'
  url: string
  choice: Choice
  picked: boolean
  /** The result goes to the clipboard, where compressing a PNG is wasted time. */
  copy: boolean
  /** A new request of the same group ends the previous one. */
  group: string
  /** This other group ends too, unless it is doing the same. */
  replaces?: string
  /** Size on screen in device pixels, for drawings without a size of their own. */
  view: [number, number]
}

export type EngineRequest = RunRequest | { id: string; op: 'stop'; group: string }

export type EngineReply = {
  id: string
  blob?: Blob
  /** A URL for `blob`, which only a document can create. */
  href?: string
  fmt?: Format
  original?: Format
  /** Transparent areas were filled with white. */
  white?: boolean
  error?: Failure
}
