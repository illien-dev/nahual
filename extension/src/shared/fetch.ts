/** What the browser sends for images, so a server that chooses the format sends the one on screen. */
const ACCEPT = 'image/avif,image/webp,image/apng,image/svg+xml,image/*,*/*;q=0.8'

export async function fetchImage(url: string, signal?: AbortSignal, headers?: Record<string, string>): Promise<Response> {
  const response = await fetch(url, { signal: signal ?? null, credentials: 'include', headers: { Accept: ACCEPT, ...headers } })
  if (!response.ok) throw new Error(String(response.status))
  return response
}
