// Builds the unpacked extension into dist/extension and the Windows installer, which is published apart, next to it.
// `--no-helper` leaves the installer out.
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { build, transform } from 'esbuild'

process.chdir(fileURLToPath(new URL('..', import.meta.url)))
const OUT = 'dist/extension'
const run = (command, ...args) => execFileSync(command, args, { stdio: 'inherit' })

rmSync(OUT, { recursive: true, force: true })
mkdirSync(OUT, { recursive: true })

const { version } = JSON.parse(readFileSync('package.json', 'utf8'))
const manifest = { ...JSON.parse(readFileSync('extension/manifest.json', 'utf8')), version }
writeFileSync(`${OUT}/manifest.json`, JSON.stringify(manifest))
// The store gives the key itself and refuses a manifest that has one.
mkdirSync('dist/store', { recursive: true })
writeFileSync('dist/store/manifest.json', JSON.stringify({ ...manifest, key: undefined }))
for (const path of ['_locales', 'icons']) cpSync(`extension/${path}`, `${OUT}/${path}`, { recursive: true })

const SETUP = 'dist/nahual-setup.exe'
rmSync(SETUP, { force: true })
if (process.platform === 'win32' && !process.argv.includes('--no-helper')) {
  run('cargo', 'build', '--quiet', '--release', '--package', 'nahual-helper')
  cpSync('target/release/nahual-helper.exe', SETUP)
}
/** The extension only accepts the installer built with it. */
const define = { SETUP_SHA256: JSON.stringify(existsSync(SETUP) ? createHash('sha256').update(readFileSync(SETUP)).digest('hex') : '') }

const css = async (...files) => (await transform(files.map((file) => readFileSync(file, 'utf8')).join('\n'), { loader: 'css', minify: true, target: 'chrome157' })).code.trim()
/** Styles travel inside the scripts as text, which the bundler does not make smaller by itself. */
const styles = { name: 'styles', setup: ({ onLoad }) => onLoad({ filter: /\.css$/ }, async ({ path }) => ({ contents: await css(path), loader: 'text' })) }
const options = { bundle: true, minify: true, target: 'chrome157', legalComments: 'none', define, plugins: [styles], logLevel: 'warning' }
const src = (name) => `extension/src/${name}`
const scripts = { content: 'content/content.ts', ui: 'ui/ui.ts', engine: 'engine/engine.ts', encode: 'engine/encode.worker.ts', popup: 'popup/popup.ts', install: 'install/install.ts', clip: 'clip/clip.ts', worker: 'worker/worker.ts' }
// Pages that wait for data before drawing. The scripts of web pages cannot be modules.
const MODULES = ['popup', 'install']
const entries = (keep) => Object.entries(scripts).filter(([name, path]) => keep(name) && existsSync(src(path))).map(([out, path]) => ({ in: src(path), out }))
await build({ ...options, format: 'iife', outdir: OUT, entryPoints: entries((name) => !MODULES.includes(name)) })
await build({ ...options, format: 'esm', outdir: OUT, entryPoints: entries((name) => MODULES.includes(name)) })
for (const page of ['engine/engine.html', 'popup/popup.html', 'install/install.html', 'clip/clip.html'])
  if (existsSync(src(page))) cpSync(src(page), `${OUT}/${page.split('/')[1]}`)
writeFileSync(`${OUT}/page.css`, await css(...['palette', 'page', 'slider', 'logo'].map((name) => src(`shared/${name}.css`))))

run('cargo', 'build', '--quiet', '--release', '--package', 'nahual-codec', '--target', 'wasm32-unknown-unknown')
const features = ['simd', 'bulk-memory', 'sign-ext', 'nontrapping-float-to-int', 'mutable-globals'].map((f) => `--enable-${f}`)
run(process.execPath, 'node_modules/binaryen/bin/wasm-opt', '-O3', ...features, 'target/wasm32-unknown-unknown/release/nahual_codec.wasm', '-o', `${OUT}/codec.wasm`)
