import type { EngineReply, EngineRequest, RunRequest } from '../engine/protocol.ts'

declare const self: ServiceWorkerGlobalScope

const waiting = new Map<string, (reply: EngineReply) => void>()
let opening: Promise<void> | undefined

self.addEventListener('message', ({ data }) => {
  waiting.get(data.id)?.(data)
  waiting.delete(data.id)
})

const find = async () => (await self.clients.matchAll({ includeUncontrolled: true })).find((c) => c.url.includes('/engine.html'))

async function open(): Promise<Client> {
  if (!(await chrome.offscreen.hasDocument())) {
    opening ??= chrome.offscreen
      .createDocument({ url: 'engine.html', reasons: ['WORKERS', 'BLOBS'], justification: 'Converts images without blocking the browser.' })
      .finally(() => (opening = undefined))
    await opening
  }
  const client = await find()
  if (!client) throw new Error('no engine')
  return client
}

export async function engine(request: Omit<RunRequest, 'id' | 'op'>): Promise<EngineReply> {
  const id = crypto.randomUUID()
  const client = await open()
  return new Promise((resolve) => {
    waiting.set(id, resolve)
    client.postMessage({ ...request, id, op: 'run' } satisfies EngineRequest)
  })
}

export async function stop(group: string) {
  const request: EngineRequest = { id: '', op: 'stop', group }
  ;(await find())?.postMessage(request)
}
