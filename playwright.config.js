import { defineConfig } from '@playwright/test'
import { existsSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
const windows = process.platform === 'win32'
const local = windows ? '.venv\\Scripts\\python.exe' : '.venv/bin/python'
const python = existsSync(local) ? local : 'python'
const live = process.env.LIVE_DEMO === '1'
const baseURL = live ? 'https://truthsync-demo.onrender.com' : 'http://127.0.0.1:8217'
const staticDemo = live || process.env.SHOWCASE === '1'
const apiPort = staticDemo ? 8218 : 8217
export default defineConfig({
  testDir: 'tests',
  testMatch: live ? 'workspace.spec.js' : '*.spec.js',
  grep: live ? /A user upload|A text PDF/ : undefined,
  workers: 1,
  expect: { timeout: live ? 30000 : 8000 },
  timeout: 90000,
  outputDir: 'test-results/playwright',
  use: {
    baseURL,
    viewport: { width: 1536, height: 864 },
    channel: windows ? 'msedge' : undefined,
    screenshot: 'only-on-failure',
  },
  webServer: live
    ? undefined
    : [
        {
          command:
            python +
            ' -m uvicorn --app-dir tests webserver:app --port ' +
            apiPort +
            ' --log-level warning',
          url: 'http://127.0.0.1:' + apiPort + '/api/health',
          timeout: 90000,
          env: {
            TRUTHSYNC_DATA: 'test-results/web-' + randomUUID(),
            TRUTHSYNC_PUBLIC_DEMO: staticDemo ? '1' : '0',
            TRUTHSYNC_DEMO_ORIGIN: staticDemo ? 'https://truthsync-demo.onrender.com' : '',
            TRUTHSYNC_KEY: '',
            TRUTHSYNC_VERIFY_KEY: '',
            TRUTHSYNC_DATABASE_URL: '',
            TRUTHSYNC_USERS: '{}',
            TRUTHSYNC_CHAT_URL: '',
            TRUTHSYNC_WEBHOOK: '',
          },
        },
        ...(staticDemo
          ? [
              {
                command: python + ' -m http.server 8217 --bind 127.0.0.1 --directory dist-showcase',
                url: baseURL,
              },
            ]
          : []),
      ],
})
