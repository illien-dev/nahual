import assert from 'node:assert/strict'
import { test } from 'node:test'
import { fileName } from '../../extension/src/shared/filename.ts'
import { type Choice, type Format, resolve } from '../../extension/src/shared/formats.ts'
import { compareText, dictionaries, sizeText, strings } from '../../extension/src/shared/i18n.ts'
import { sniff } from '../../extension/src/shared/sniff.ts'

const bytes = (...parts: (string | number[])[]) =>
  Uint8Array.from(parts.flatMap((p) => (typeof p === 'string' ? [...p].map((c) => c.charCodeAt(0)) : p)))

test('sniff takes no time with a file made to stop it', () => {
  const start = performance.now()
  for (const text of ['<!---->'.repeat(600), '<?a?>'.repeat(800), '<!DOCTYPE svg[]>'.repeat(250), `<!DOCTYPE svg[${']'.repeat(4000)}`]) assert.equal(sniff(bytes(text)), null)
  assert.ok(performance.now() - start < 500)
})

test('sniff tells every format from its first bytes', () => {
  const cases: [Format | null, Uint8Array][] = [
    ['PNG', bytes([0x89], 'PNG\r\n', [0x1a, 0x0a])],
    ['JPG', bytes([0xff, 0xd8, 0xff, 0xe0])],
    ['GIF', bytes('GIF89a')],
    ['WebP', bytes('RIFF', [1, 2, 3, 4], 'WEBPVP8 ')],
    ['AVIF', bytes([0, 0, 0, 0x20], 'ftypavif')],
    ['AVIF', bytes([0, 0, 0, 0x20], 'ftypmif1', [0, 0, 0, 0], 'miafavif')],
    ['BMP', bytes('BM', [1, 2, 3, 4, 0, 0, 0, 0, 54, 0, 0, 0])],
    ['ICO', bytes([0, 0, 1, 0, 1, 0])],
    ['TIFF', bytes('II*', [0])],
    ['TIFF', bytes('MM', [0], '*')],
    ['SVG', bytes('<svg xmlns="http://www.w3.org/2000/svg">')],
    ['SVG', bytes([0xef, 0xbb, 0xbf], '\n<?xml version="1.0"?><!-- <html> --><!DOCTYPE svg><svg>')],
    [null, bytes('<!doctype html><html><body><svg></svg>')],
    [null, bytes('RIFF', [1, 2, 3, 4], 'WAVE')],
    [null, bytes([0, 0, 0, 0x20], 'ftypisom')],
    [null, bytes()],
  ]
  for (const [format, head] of cases) assert.equal(sniff(head), format, new TextDecoder('latin1').decode(head))
})

const choice = (fmt: Choice['fmt'], q = 85, png: Choice['png'] = 0): Choice => ({ fmt, q, png })

test('an image already in the requested format is delivered intact', () => {
  assert.deepEqual(resolve(choice('Original'), 'WebP'), { fmt: 'WebP', q: 100, png: 0, intact: true })
  assert.deepEqual(resolve(choice('Original'), 'PNG'), { fmt: 'PNG', q: 100, png: 0, intact: true })
  assert.deepEqual(resolve(choice('Original'), 'SVG'), { fmt: 'SVG', q: 100, png: 0, intact: true })
  assert.equal(resolve(choice('JPG'), 'JPG').intact, true)
  assert.equal(resolve(choice('GIF'), 'GIF').intact, true)
  assert.equal(resolve(choice('JPG', 60), 'JPG', true).intact, false)
  assert.equal(resolve(choice('JPG', 100), 'JPG', true).intact, true)
  assert.equal(resolve(choice('GIF', 60), 'GIF', true).intact, true)
})

test('a PNG asked for as PNG is optimized or reduced, never passed off as intact', () => {
  assert.deepEqual(resolve(choice('PNG'), 'PNG'), { fmt: 'PNG', q: 85, png: 0, intact: false })
  assert.deepEqual(resolve(choice('PNG', 85, 2), 'PNG'), { fmt: 'PNG', q: 85, png: 2, intact: false })
})

test('other formats are converted with the chosen settings', () => {
  assert.deepEqual(resolve(choice('AVIF', 70), 'JPG'), { fmt: 'AVIF', q: 70, png: 0, intact: false })
})

test('an unknown original is delivered as PNG', () => {
  assert.deepEqual(resolve(choice('Original'), null), { fmt: 'PNG', q: 85, png: 0, intact: false })
})

test('file names come from the address and are valid on Windows', () => {
  assert.equal(fileName('https://a.example/b/lago%20azul.webp?x=1', 'PNG'), 'lago azul.png')
  assert.equal(fileName('https://a.example/foto.final.jpg', 'JPG'), 'foto.final.jpg')
  assert.equal(fileName('https://a.example/v1.2', 'WebP'), 'v1.2.webp')
  assert.equal(fileName('https://a.example/', 'TIFF'), 'image.tif')
  assert.equal(fileName('https://a.example/CON', 'PNG'), 'image.png')
  assert.equal(fileName('https://a.example/con.jpg', 'PNG'), 'image.png')
  assert.equal(fileName('https://a.example/a%3Ab%2Fc%22%0Ad.png', 'PNG'), 'a b c d.png')
  assert.equal(fileName('https://a.example/%E0%A4%A.png', 'PNG'), '%E0%A4%A.png')
  assert.equal(fileName('https://a.example/...%20.png', 'PNG'), 'image.png')
  assert.equal(fileName('https://a.example/a~b.png', 'PNG'), 'a_b.png')
  assert.equal(fileName('data:image/png;base64,AAAA', 'PNG'), 'image.png')
  assert.equal(fileName('blob:https://a.example/0b1c-2d', 'PNG'), 'image.png')
  const long = fileName(`https://a.example/${'😀'.repeat(300)}.png`, 'WebP')
  assert.ok(long.length <= 120 && long.endsWith('.webp') && long.isWellFormed(), long)
})

test('the language follows the browser unless one is chosen', () => {
  assert.equal(strings('auto', 'es-MX'), dictionaries.es)
  assert.equal(strings('auto', 'fr'), dictionaries.en)
  assert.equal(strings('auto', ''), dictionaries.en)
  assert.equal(strings('auto', 'est'), dictionaries.en)
  assert.equal(strings('en', 'es'), dictionaries.en)
  assert.equal(strings('es', 'en-US'), dictionaries.es)
})

test('both languages have every text', () => {
  assert.deepEqual(Object.keys(dictionaries.es).sort(), Object.keys(dictionaries.en).sort())
  for (const d of Object.values(dictionaries)) for (const [k, v] of Object.entries(d)) assert.ok(v, k)
})

test('sizes and comparisons read naturally', () => {
  const { en, es } = dictionaries
  assert.equal(sizeText(300, en), '1 KB')
  assert.equal(sizeText(412_000, en), '412 KB')
  assert.equal(sizeText(2_840_000, en), '2.8 MB')
  assert.equal(sizeText(2_840_000, es), '2,8 MB')
  assert.equal(compareText(1.01, en), 'same as the original')
  assert.equal(compareText(0.54, en), '46% smaller than the original')
  assert.equal(compareText(0.54, es), '46\u00a0% menos que el original')
  assert.equal(compareText(1.4, en), '40% larger than the original')
  assert.equal(compareText(6.93, es), '6,9 veces el original')
})
