import { defineConfig } from '@playwright/test'

/** The helper tests go in order and most of them copy. */
const CLIPBOARD = /@clipboard|helper\.spec/

export default defineConfig({
  testDir: 'tests/e2e',
  timeout: 20_000,
  expect: { timeout: 4_000 },
  fullyParallel: true,
  workers: process.env.CI ? 2 : 5,
  forbidOnly: !!process.env.CI,
  reporter: 'line',
  // There is only one clipboard: the tests that use it take turns.
  projects: [
    { name: 'clipboard', grep: CLIPBOARD, workers: 1 },
    { name: 'rest', grepInvert: CLIPBOARD },
  ],
})
