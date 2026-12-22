// Draws the extension icons and the Windows icon. Run it again only when the drawing changes.
import { writeFileSync } from 'node:fs'
import { chromium } from '@playwright/test'

const drawing = (size) => {
  const stroke = size <= 16 ? 2 : 1.7
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 24 24"><rect width="24" height="24" rx="6" fill="#0B6E4F"/><g transform="translate(2 2)" fill="none" stroke="#fff" stroke-width="${stroke}" stroke-linecap="round" stroke-linejoin="round"><rect x="7" y="7" width="10" height="10" rx="2.5"/><path d="M13 4.6A2 2 0 0 0 11.2 3.5H5.5a2 2 0 0 0-2 2v5.7A2 2 0 0 0 4.6 13"/></g></svg>`
}

const browser = await chromium.launch()
const page = await browser.newPage()
const png = async (size) => {
  await page.setViewportSize({ width: size, height: size })
  await page.setContent(`<body style="margin:0">${drawing(size)}`)
  return page.locator('svg').screenshot({ omitBackground: true })
}
for (const size of [16, 32, 48, 128]) writeFileSync(new URL(`../extension/icons/${size}.png`, import.meta.url), await png(size))

const sizes = [16, 24, 32, 48, 64, 256]
const images = []
for (const size of sizes) images.push(await png(size))
const head = Buffer.alloc(6 + 16 * sizes.length)
head.writeUInt16LE(1, 2)
head.writeUInt16LE(sizes.length, 4)
let offset = head.length
images.forEach((image, i) => {
  const at = 6 + 16 * i
  head[at] = head[at + 1] = sizes[i] % 256
  head.writeUInt16LE(1, at + 4)
  head.writeUInt16LE(32, at + 6)
  head.writeUInt32LE(image.length, at + 8)
  head.writeUInt32LE(offset, at + 12)
  offset += image.length
})
writeFileSync(new URL('../crates/helper/app.ico', import.meta.url), Buffer.concat([head, ...images]))
await browser.close()
