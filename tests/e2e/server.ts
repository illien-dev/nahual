import { readFileSync } from 'node:fs'
import { createServer, type IncomingMessage } from 'node:http'
import type { AddressInfo } from 'node:net'

const TYPES: Record<string, string> = { jpg: 'image/jpeg', png: 'image/png', webp: 'image/webp', avif: 'image/avif', gif: 'image/gif', svg: 'image/svg+xml' }

export const fixture = (name: string) => readFileSync(new URL(`../fixtures/${name}`, import.meta.url))

/**
 * Serves the fixtures and a few awkward sites. `localhost` and `127.0.0.1` are two secure sites; `*.test` is insecure.
 * - /img/<file>          the image
 * - /protected/<file>    only when the Referer is one of our pages
 * - /negotiated          WebP when the client accepts it, else JPG
 * - /as/<file>/<name>    the image under a name that says something else
 * - /plain/<file>        a server that ignores Range
 * - /endless/<file>      a server that ignores Range and never finishes
 * - /once/<file>         only the first time
 * - /login.png           an HTML page with status 200
 * - /missing.png         404
 * - /page?<html>         a page with that body; `csp=1` adds a strict policy
 */
export async function startServer() {
  const log: { url: string; headers: IncomingMessage['headers'] }[] = []
  const server = createServer((request, response) => {
    const url = new URL(request.url!, 'http://x')
    const send = (body: Buffer | string, type: string, status = 200) => {
      const all = Buffer.from(body as string)
      const range = /^bytes=0-(\d+)$/.exec(request.headers.range ?? '')
      if (range && status === 200) {
        const part = all.subarray(0, Number(range[1]) + 1)
        response.writeHead(206, { 'content-type': type, 'content-range': `bytes 0-${part.length - 1}/${all.length}` })
        return response.end(part)
      }
      response.writeHead(status, { 'content-type': type, 'content-length': all.length })
      response.end(all)
    }
    log.push({ url: request.url!, headers: request.headers })
    const [, kind, name = ''] = url.pathname.split('/')
    const image = (file: string) => send(fixture(file), TYPES[file.split('.').pop()!] ?? 'application/octet-stream')
    if (kind === 'favicon.ico') return response.writeHead(204).end()
    if (kind === 'img') return image(decodeURIComponent(name))
    if (kind === 'as') return image(name)
    if (kind === 'once') {
      response.setHeader('cache-control', 'no-store')
      return log.filter((r) => r.url === request.url).length > 1 ? send('gone', 'text/plain', 403) : image(name)
    }
    if (kind === 'plain' || kind === 'endless') {
      response.writeHead(200, { 'content-type': 'image/jpeg', ...(kind === 'plain' && { 'content-length': fixture(name).length }) })
      response.write(fixture(name))
      return kind === 'plain' && response.end()
    }
    if (kind === 'protected') return /:\d+\/(page.*)?$/.test(request.headers.referer ?? '') ? image(name) : send('forbidden', 'text/plain', 403)
    if (kind === 'negotiated') return image(request.headers.accept?.includes('image/webp') ? 'photo.webp' : 'photo.jpg')
    if (kind === 'login.png') return send('<!doctype html><title>Log in</title>', 'text/html')
    if (kind !== 'page') return send('not found', 'text/plain', 404)
    if (url.searchParams.has('csp')) response.setHeader('content-security-policy', "default-src 'none'; img-src *; style-src 'unsafe-inline'")
    send(`<!doctype html><meta charset="utf-8"><style>body{margin:0;font:16px sans-serif}</style>${url.searchParams.get('html') ?? ''}`, 'text/html')
  })
  await new Promise<void>((done) => server.listen(0, done))
  const { port } = server.address() as AddressInfo
  return {
    port,
    log,
    /** Another site than `page`. */
    img: (path: string) => `http://127.0.0.1:${port}/${path}`,
    page: (html: string, { host = 'localhost', csp = false } = {}) =>
      `http://${host}:${port}/page?${new URLSearchParams({ html, ...(csp && { csp: '1' }) })}`,
    close: () => new Promise((done) => server.close(done).closeAllConnections()),
  }
}
