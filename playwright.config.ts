import { defineConfig } from '@playwright/test'

export default defineConfig({
  testDir: 'tests/e2e',
  timeout: 20_000,
  expect: { timeout: 4_000 },
  fullyParallel: false,
  workers: process.env.CI ? 2 : 5,
  forbidOnly: !!process.env.CI,
  reporter: 'line',
})
