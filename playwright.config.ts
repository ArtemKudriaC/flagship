import { defineConfig } from '@playwright/test'

export default defineConfig({
  testDir: 'tests',
  timeout: 1800000,
  workers: 1,
  reporter: [['list']],
})
