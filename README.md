<img src="brand/motion/nahual-animated.svg" alt="" width="96" height="96">

# Nahual

A browser extension that puts two buttons on any image you point at: copy and download. You choose the format and the quality, and it always tells you the original format.

In Mesoamerican tradition, a nahual is a person who can take another shape.

- **Copies as PNG by default**, without losing quality. An optional helper for Windows also copies real JPG, WebP, AVIF, GIF, TIFF, BMP, ICO and SVG files, ready to paste in a folder or an email.
- **Downloads** in the original format or in any of the others.
- **Shows the real size** of the result before you copy or download it.
- **Remembers** your format, quality, button position and language. English, or Spanish when the browser is in Spanish.
- **Works on your computer.** Images are not sent anywhere.

It needs Chrome, Brave, Edge or another browser based on Chromium 157 or later. The helper needs Windows 10 (1809) or later, 64 bits.

## Try it

You need [Node.js](https://nodejs.org) 24 and [Rust](https://rustup.rs) with the WebAssembly target.

```sh
rustup target add wasm32-unknown-unknown
npm ci
cargo xtask build
```

Then open `brave://extensions` or `chrome://extensions`, turn on developer mode, choose **Load unpacked** and pick `dist/extension`.

To copy in any format, open the settings from the icon of the extension and press **Install**. The installer is downloaded from the [releases](https://github.com/illien-dev/nahual/releases) of this repository and the extension checks that it is the one built with it. In a build of your own, open `dist/nahual-setup.exe` by hand instead. It asks for no administrator permission and can be removed from the installed apps of Windows. It is not signed yet, so Windows or an antivirus may show a warning.

## How it is made

| Folder | What it does | Made with |
|---|---|---|
| `extension/` | Buttons, settings and conversions | TypeScript, no libraries |
| `crates/codec/` | Encodes PNG, GIF, TIFF, BMP and ICO | Rust, compiled to WebAssembly |
| `crates/helper/` | The helper and its installer, in one program | Rust and the Windows API |
| `crates/xtask/` | Builds, checks, measures and packages | Rust |
| `brand/` | Logo, colors and pictures for the stores | SVG and HTML |
| `site/` | The website, a repository of its own added as a submodule | Astro |

Every page loads 2.6 KB. The rest arrives when you point at an image, and the converter leaves the memory after 30 seconds without use. The helper runs only while it copies. All the measurements are in [docs/performance.md](docs/performance.md).

## Development

```sh
cargo xtask check      # format, types, lint, tests and size limits
cargo xtask measure    # speed and memory, into docs/performance.md
cargo xtask package    # the zip for the store and the installer, in dist/
```

Tests that copy something run with a clipboard of their own, so they do not touch yours.

The website shows the extension working, so it carries a copy: after changing the extension, run `cargo xtask build` here and `npm run sync` in `site/`. To get it when cloning, use `git clone --recurse-submodules`.

## License

[MIT](LICENSE)
