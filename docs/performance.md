# Performance

Written by `cargo xtask measure` for version 0.1.0 on 2026-12-22. Do not edit it by hand.

AMD Ryzen 9 7950X3D 16-Core Processor, 32 threads, Windows 10.0.26100, Chromium 161.0.8219.4.

## Size

| | Measured | Goal |
|---|---:|---:|
| `content.js`, on every page | 2.6 KB | ≤ 6 KB |
| `ui.js`, on a page when the first image is pointed at | 25 KB | ≤ 25 KB |
| `codec.wasm`, when something is converted | 295 KB | ≤ 400 KB |
| Helper and its installer, one file | 324 KB | ≤ 500 KB |

`cargo xtask check` fails when a file grows past its limit in `budgets.json`.

## Speed and memory

| | Measured | Goal |
|---|---:|---:|
| Running `content.js` when a page loads (median) | 0.27 ms | ≤ 1 ms |
| Each pointer event on a page (95th percentile of 1200) | 0.034 ms | ≤ 0.1 ms |
| Copying a photo as PNG, loading the converter (once) | 155 ms |  |
| Copying a photo as PNG (median) | 109 ms | ≤ 300 ms |
| Converting it to AVIF (median) | 100 ms | ≤ 200 ms |
| Downloading it as lossless PNG (median) | 1429 ms | ≤ 3000 ms |
| Stopping a conversion (slowest of 5) | 1.6 ms | ≤ 50 ms |
| Time until an unused converter leaves the memory | 30 s | ≤ 32 s |
| Helper: from the last byte of a 1 MB file to the clipboard (median) | 4.2 ms | ≤ 20 ms |
| Helper: the whole visit, starting the program included (median) | 13 ms |  |
| Helper: programs left running | 0 | 0 |

The photo is drawn by the script, so it is the same on every computer: 2400 × 1800, WebP, 625 KB, served from the same computer, and every measurement uses a new address so that no result is reused. Times include every message between the page, the service worker and the converter. The browser has no window during the test.
