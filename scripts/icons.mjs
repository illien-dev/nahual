// Draws the extension icons and the Windows icon from the logo. Run it again only when the logo changes.
import { readFileSync, writeFileSync } from 'node:fs'
import { chromium } from '@playwright/test'

const brand = (path) => readFileSync(new URL(`../brand/${path}`, import.meta.url), 'utf8')
const [small, big] = [brand('web/favicon.svg'), brand('logo/nahual-symbol-color.svg')]
/** The opening is two whole pixels wide, or it would look like dirt. */
const tiny = small.replace('</svg>', '<path fill="#FF9E1B" d="M112 32h32v200h-32z"/></svg>')

const browser = await chromium.launch()
const page = await browser.newPage()
/** Small sizes have a drawing of their own, with bigger eyes. */
const png = async (size, margin = 0) => {
  await page.setViewportSize({ width: size, height: size })
  await page.setContent(`<style>body{margin:0}svg{display:block;box-sizing:border-box;width:${size}px;height:${size}px;padding:${margin}px}</style>${size > 48 ? big : size > 16 ? small : tiny}`)
  return page.screenshot({ omitBackground: true })
}
for (const size of [16, 32, 48]) writeFileSync(new URL(`../extension/icons/${size}.png`, import.meta.url), await png(size))
// The store wants room around this one.
writeFileSync(new URL('../extension/icons/128.png', import.meta.url), await png(128, 16))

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
