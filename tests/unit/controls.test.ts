import assert from 'node:assert/strict'
import { globSync, readFileSync } from 'node:fs'
import { test } from 'node:test'

/** Everything a person sees or touches is drawn by Nahual: the ones of the browser look different on each system. */
test('no control comes from the browser', () => {
  const generic = /h\(\s*'(?:select|option|input|textarea|progress|meter|dialog|details)'|<(?:select|input|textarea|progress|meter|dialog|details)\b|^\s*title:|\btitle="|\b(?:alert|confirm|prompt)\(/m
  // i18n.ts holds texts, and find.ts looks for controls of the page.
  const files = globSync('extension/src/{popup,install,ui,shared}/*.{ts,html}')
  assert.ok(files.length > 10)
  assert.deepEqual(files.filter((file) => generic.test(readFileSync(file, 'utf8'))), [])
})
