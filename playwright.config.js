import { defineConfig } from '@playwright/test'
import { existsSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
const windows = process.platform === 'win32'
const local = windows ? '.venv\\Scripts\\python.exe' : '.venv/bin/python'
const python = existsSync(local) ? local : 'python'
const baseURL = 'http://127.0.0.1:8217'
const staticDemo = process.env.SHOWCASE === '1'
export default defineConfig({
  testDir: 'tests',
  testMatch: '*.spec.js',
  workers: 1,
  timeout: 90000,
  outputDir: 'test-results/playwright',
  use: {
    baseURL,
    viewport: { width: 1536, height: 864 },
    channel: windows ? 'msedge' : undefined,
    screenshot: 'only-on-failure',
  },
  webServer: {
    command:
      python +
      (staticDemo
        ? ' -m http.server 8217 --bind 127.0.0.1 --directory dist-showcase'
        : ' -m uvicorn --app-dir tests webserver:app --port 8217 --log-level warning'),
    url: baseURL + (staticDemo ? '/' : '/api/health'),
    timeout: 90000,
    env: {
      TRUTHSYNC_DATA: 'test-results/web-' + randomUUID(),
      TRUTHSYNC_PUBLIC_DEMO: '0',
      TRUTHSYNC_KEY: '',
      TRUTHSYNC_VERIFY_KEY: '',
      TRUTHSYNC_DATABASE_URL: '',
      TRUTHSYNC_USERS: '{}',
      TRUTHSYNC_CHAT_URL: '',
      TRUTHSYNC_WEBHOOK: '',
    },
  },
})
