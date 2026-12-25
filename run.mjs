import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'

const local = process.platform === 'win32' ? '.venv/Scripts/python.exe' : '.venv/bin/python'
const python = existsSync(local) ? local : 'python'
const task = process.argv[2]
const server = ['uvicorn', 'server.app:app', '--host', '127.0.0.1', '--port', '8000']
const tasks = {
  start: server,
  dev: [...server, '--reload', '--reload-dir', 'server'],
  test: ['unittest', 'discover', '-s', 'tests', '-v'],
  benchmark: ['evaluation.benchmark'],
}
const backend = spawn(python, ['-m', ...tasks[task]], { stdio: 'inherit' })
backend.on('exit', (code) => process.exit(code ?? 0))
process.on('exit', () => backend.kill())
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => process.exit(0))
if (task === 'dev') {
  const { createServer } = await import('vite')
  const vite = await createServer({ server: { host: '127.0.0.1' } })
  await vite.listen()
  vite.printUrls()
}
