- `cargo xtask check` has to pass before a commit. `cargo xtask` lists the other tasks.
- Commit messages: Conventional Commits, in English.
- `docs/superpowers/specs/2026-12-22-nahual-design.md` — the agreed behavior and why; read it before changing any.
- `docs/chrome-web-store.md` — steps to publish a version; read it before a release: the extension only accepts the installer built with it.

## Tests
- End-to-end tests use `dist/extension`: run `cargo xtask build` first, then `npm run e2e -- ui.spec.ts`. With `npx playwright test` alone, `helper.spec.ts` skips itself.
- Never write to the clipboard of the person using the computer. Helper tests that copy start with `private_clipboard()`; the ones that open windows start with `unseen_desktop()`, because windows are not painted in the private one and a crash while painting would go unseen.
- The tests that install the helper skip themselves when it is already installed on the computer.

## Extension
- The interface never names a format that will not be the one copied. Without the helper, only PNG can be copied.
- `content.js` runs on every page: anything that can wait goes in `ui.js`.
- Build elements with `h()` from `extension/src/shared/dom.ts`: the policies of some pages forbid parsing HTML.
- Every text goes in English and Spanish: `extension/src/shared/i18n.ts` and `crates/helper/src/strings.rs`.
- AVIF is encoded by the browser with `prefer-software`: with the graphics card Brave crashes in 4:2:0 and takes seconds to start. Do not add `ravif`: antivirus programs delete one of the programs it builds.
- Translucent pixels go through a `float16` canvas; an 8-bit one changes their color.

## Kept in step by hand
- Formats by their first bytes: `extension/src/shared/sniff.ts` and `crates/helper/src/file.rs`.
- The product name and the extension ID: `extension/src/shared/name.ts`, `crates/helper/src/name.rs` and `key` in `extension/manifest.json`. The Chrome Web Store gave that key and holds its private half.

## Performance
- Raise a limit in `budgets.json` only when the change is worth the bytes, and say why in the commit.
- `docs/performance.md` is written by `cargo xtask measure`, which takes about a minute. Results that were kept from a previous conversion are not measurements: use a new address each time.
