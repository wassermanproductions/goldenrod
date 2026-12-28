import { defineConfig } from '@playwright/test'
// Every test launches its own app with its own data folder, so they can run side by side.
export default defineConfig({ testDir: 'tests/e2e', timeout: 60000, fullyParallel: true, workers: process.env.CI ? 2 : 3, retries: 0, reporter: 'list' })
