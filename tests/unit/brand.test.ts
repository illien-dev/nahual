import assert from 'node:assert/strict'
import { globSync, readFileSync } from 'node:fs'
import { test } from 'node:test'

const read = (path: string) => readFileSync(path, 'utf8').toLowerCase()
const { colors } = JSON.parse(read('brand/tokens.json')) as { colors: Record<string, string> }

/** The colors of the extension, light and dark. */
function palette(): Record<string, string>[] {
  const css = read('extension/src/shared/palette.css')
  const long = (color: string) => (color.length === 4 ? color.replace(/[\da-f]/g, '$&$&') : color)
  const names = [...css.matchAll(/--([\w-]+): (?:light-dark\()?(#[\da-f]+)(?:, (#[\da-f]+))?/g)]
  return [2, 3].map((i) => Object.fromEntries(names.map((name) => [name[1]!, long(name[i] ?? name[2]!)])))
}

function contrast(a: string, b: string) {
  const [low, high] = [a, b]
    .map((color) => {
      const [r, g, b] = [1, 3, 5].map((i) => parseInt(color.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
      return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!
    })
    .sort((a, b) => a - b)
  return (high! + 0.05) / (low! + 0.05)
}

test('the extension and the installer have the colors of the brand', () => {
  for (const { accent, on, page, ink } of palette()) {
    assert.equal(accent, colors.brand)
    assert.equal(on, colors.onbrand)
    assert.deepEqual([page, ink].sort(), [colors.ink, colors.paper].sort())
  }
  const rust = read('crates/helper/src/window.rs')
  for (const [i, name] of ['light', 'dark'].entries()) {
    const block = new RegExp(`const ${name}: palette = palette \\{([^}]+)\\}`).exec(rust)![1]!
    const { bg, ...others } = palette()[i]!
    for (const [, field, value] of block.matchAll(/(\w+): 0x([\da-f]{6})/g))
      if (field !== 'error' && field !== 'error_tint') assert.equal(`#${value}`, field === 'back' ? bg : others[field!.replace('_', '-')], `${name} ${field}`)
  }
})

test('no color is left out of the palette', () => {
  const files = globSync('extension/src/**/*.{css,html,ts}').filter((file) => !file.includes('palette'))
  assert.ok(files.length > 20)
  // White on red is the only one that does not change with the theme.
  assert.deepEqual(files.filter((file) => /#(?!fff\b)[\da-f]{3,8}\b/i.test(readFileSync(file, 'utf8').replaceAll('#site', ''))), [])
})

test('every text and line can be read, in light and dark', () => {
  for (const [i, c] of palette().entries()) {
    const check = (least: number, ...pairs: string[]) => {
      for (const pair of pairs) {
        const [front, back] = pair.split('/') as [string, string]
        const ratio = contrast(c[front] ?? front, c[back]!)
        assert.ok(ratio >= least, `${i ? 'dark' : 'light'} ${pair}: ${ratio.toFixed(2)}`)
      }
    }
    check(4.5, 'ink/bg', 'ink/soft', 'ink/hover', 'ink/line', 'ink/segment', 'mute/bg', 'mute/page', 'mute/soft', 'strong/bg', 'strong/soft', 'strong/tint', 'on/accent', 'on/accent-hover', '#ffffff/error')
    check(3, 'strong/page', 'off/bg')
  }
})
