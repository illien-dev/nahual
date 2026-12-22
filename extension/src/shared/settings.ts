import type { Choice } from './formats.ts'
import type { Language } from './i18n.ts'

export type Corner = 'tl' | 'tr' | 'bl' | 'br'

export interface Settings {
  copy: Choice
  save: Choice
  corner: Corner
  /** Images whose shorter side is smaller than this on screen are ignored. */
  min: number
  lang: Language
  /** Hosts where the extension is off. */
  off: string[]
  /** Whether the Windows helper answered last time. */
  helper: boolean
}

const PNG: Choice = { fmt: 'PNG', q: 85, png: 0 }
const SHARED = { save: PNG, corner: 'tr', min: 48, lang: 'auto', off: [] } satisfies Omit<Settings, 'copy' | 'helper'>
/** Kept on each computer, because so is the helper they depend on. */
const LOCAL = { copy: PNG, helper: false } satisfies Pick<Settings, 'copy' | 'helper'>

export async function loadSettings(): Promise<Settings> {
  const [shared, local] = await Promise.all([
    chrome.storage.sync.get<Omit<Settings, keyof typeof LOCAL>>(SHARED),
    chrome.storage.local.get<Pick<Settings, keyof typeof LOCAL>>(LOCAL),
  ])
  return { ...shared, ...local }
}

export async function saveSettings(patch: Partial<Settings>): Promise<void> {
  const entries = Object.entries(patch)
  const pick = (local: boolean) => Object.fromEntries(entries.filter(([key]) => key in LOCAL === local))
  await Promise.all([chrome.storage.sync.set(pick(false)), chrome.storage.local.set(pick(true))])
}
