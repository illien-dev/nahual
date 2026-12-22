/** The Rust encoders. See `crates/codec/src/ffi.rs`. */
interface Exports {
  memory: WebAssembly.Memory
  alloc(length: number): number
  run(op: number, pointer: number, length: number, w: number, h: number, level: number): number
  out_ptr(): number
  out_len(): number
  out_flag(): number
  release(): void
}

const OPS = { optimize: 1, png: 2, stored: 3, gif: 4, tiff: 5, bmp: 6, ico: 7, planes: 8 }

let loading: Promise<Exports> | undefined
const load = () =>
  (loading ??= WebAssembly.instantiateStreaming(fetch('codec.wasm')).then((m) => m.instance.exports as unknown as Exports))

export async function codec(op: keyof typeof OPS, input: Uint8Array | Uint8ClampedArray, w = 0, h = 0, level = 0) {
  const wasm = await load()
  const pointer = wasm.alloc(input.length)
  new Uint8Array(wasm.memory.buffer).set(input, pointer)
  let done = 0
  try {
    done = wasm.run(OPS[op], pointer, input.length, w, h, level)
  } catch {
    // It stopped halfway, as when there is no memory left. The next one starts again.
    loading = undefined
  }
  if (!done) throw new Error(op)
  const bytes = new Uint8Array(wasm.memory.buffer, wasm.out_ptr(), wasm.out_len()).slice()
  const flag = wasm.out_flag() === 1
  wasm.release()
  return { bytes, flag }
}
