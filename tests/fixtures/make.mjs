// Draws the test images. Run it again only to change them: node tests/fixtures/make.mjs
import { writeFileSync } from 'node:fs'
import { chromium } from '@playwright/test'

const browser = await chromium.launch()
const page = await browser.newPage()
const save = (name, base64) => writeFileSync(new URL(name, import.meta.url), Buffer.from(base64, 'base64'))
const files = await page.evaluate(async () => {
  const draw = (w, h, alpha) => {
    const canvas = new OffscreenCanvas(w, h)
    const g = canvas.getContext('2d')
    const image = g.createImageData(w, h)
    for (let y = 0, i = 0; y < h; y++)
      for (let x = 0; x < w; x++, i += 4) {
        const wave = Math.sin(x / 23) * Math.cos(y / 17) * 40 + ((x * 31 + y * 17) % 7)
        image.data.set([90 + wave + x / 8, 120 + wave - y / 9, 150 - wave + y / 7, alpha ? Math.min(255, (x * 300) / w) : 255], i)
      }
    g.putImageData(image, 0, 0)
    if (!alpha) {
      g.fillStyle = '#0B6E4F'
      g.fillRect(40, 40, 120, 80)
      g.font = '40px sans-serif'
      g.fillText('Nahual', 200, 100)
    }
    return canvas
  }
  const out = {}
  const add = async (name, canvas, type, quality) => (out[name] = (await (await canvas.convertToBlob({ type, quality })).bytes()).toBase64())
  await add('photo.jpg', draw(640, 480), 'image/jpeg', 0.9)
  await add('photo.webp', draw(640, 480), 'image/webp', 0.9)
  await add('photo.png', draw(320, 240), 'image/png')
  await add('alpha.png', draw(200, 150, true), 'image/png')
  await add('alpha.webp', draw(200, 150, true), 'image/webp', 1)
  await add('small.png', draw(40, 40), 'image/png')
  return out
})
for (const [name, data] of Object.entries(files)) save(name, data)

/** A GIF without compression: 7-bit literals with a clear code often enough to keep 8-bit codes. */
const frame = (color) => {
  const bytes = [0x21, 0xf9, 4, 0, 10, 0, 0, 0, 0x2c, 0, 0, 0, 0, 64, 0, 64, 0, 0, 7]
  const codes = []
  for (let i = 0; i < 64 * 64; i++) {
    if (i % 100 === 0) codes.push(128)
    codes.push(color)
  }
  codes.push(129)
  for (let i = 0; i < codes.length; i += 255) bytes.push(Math.min(255, codes.length - i), ...codes.slice(i, i + 255))
  return [...bytes, 0]
}
const palette = Array.from({ length: 128 }, (_, i) => (i === 1 ? [200, 30, 30] : i === 2 ? [30, 30, 200] : [0, 0, 0])).flat()
const gif = [...Buffer.from('GIF89a'), 64, 0, 64, 0, 0xf6, 0, 0, ...palette, ...frame(1), ...frame(2), 0x3b]
writeFileSync(new URL('animated.gif', import.meta.url), Buffer.from(gif))
writeFileSync(
  new URL('drawing.svg', import.meta.url),
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 90"><rect width="120" height="90" fill="#0b6e4f"/><circle cx="60" cy="45" r="30" fill="#fff"/></svg>\n',
)
await browser.close()
