import { createContext, useContext, useEffect, useState } from 'react'

export const showcase = import.meta.env.MODE === 'showcase'
const server = showcase ? 'https://truthsync-g1ya.onrender.com' : ''
// A real visit starts one connection. Rendering samples never waits for this call.
export const connected = showcase
  ? fetch(server + '/api/health', { credentials: 'omit', signal: AbortSignal.timeout(90000) })
      .then(async (r) => r.ok && (await r.json()).demo === true)
      .catch(() => false)
  : Promise.resolve(true)

export const labels = {
  verified: 'Verified',
  outdated: 'Outdated',
  contradiction: 'Contradiction',
  unsupported: 'Unsupported',
}
export type Status = keyof typeof labels
export const statuses = Object.keys(labels) as Status[]
export type Counts = Record<Status, number>
export type Doc = {
  id: number
  title: string
  version: number
  effective: string
  until: string | null
  expires: string | null
  authority: string
  created: string
}
export type Citation = Omit<Doc, 'until' | 'expires' | 'created'> & {
  sentence: number
  quote: string
  historical?: boolean
}
export type Claim = {
  text: string
  day: string
  status: Status
  confidence: number
  citations: Citation[]
  reason: string
  conflict: boolean
  correction: string | null
  matched?: number
  examined?: number
  explicit_date?: boolean
}
export type Result = { status: Status; confidence: number; coverage?: number; claims: Claim[] }
export type Check = Result & {
  id: number
  text: string
  as_of: string | null
  created: string
  updated: string
  elapsed: number
  sample: boolean
  reviewed: boolean
  previous: Status | null
  revision: number
}
export type History = { rows: Check[]; total: number }
export type Events = {
  more: boolean
  rows: {
    id: number
    action: string
    actor?: string
    at: string
    detail: string
    check_id: number | null
    snapshot: Result | null
  }[]
}
export type Summary = {
  role: 'admin' | 'reviewer' | 'developer' | 'visitor' | 'guest'
  actor: string
  external: boolean
  latest: import('./temporal').Run | null
  series: Record<string, Counts>
  today: string
  total: number
  pending: number
  documents: Doc[]
  conflicts: Citation[][]
  latency: number | null
  flagged: number
  corrected: number
}
export type Panel =
  | { kind: 'verify' | 'demo' | 'help' | 'search' | 'profile' | 'start' | 'end' }
  | { kind: 'check'; id: number }
  | { kind: 'document'; id: number }
  | { kind: 'upload'; doc?: Doc }
  | { kind: 'batch'; rows: Check[] }
  | { kind: 'snapshot'; result: Result }
export const pages = {
  home: 'TruthSync',
  overview: 'Overview',
  lab: 'AI playground',
  verifications: 'Verifications',
  knowledge: 'Knowledge base',
  time: 'Time machine',
  impact: 'Update impact',
  review: 'Review queue',
  audit: 'Audit log',
  benchmarks: 'Benchmarks',
  api: 'API access',
}
export type Page = keyof typeof pages
export type Space = 'demo' | 'workspace'
export const spaces = { demo: 'Demo workspace', workspace: 'My workspace' }

export const Workspace = createContext<{
  base: string
  summary: Summary
  days: number
  setDays: (n: number) => void
  version: number
  open: (p: Panel | null) => void
  refresh: (notice?: string) => void
  go: (dest: Page, query?: string) => void
  query: string
  space: Space
  selectSpace: (space: Space, destination?: Page) => void
}>(null!)
export const useApp = () => useContext(Workspace)

// Public session credentials belong to this tab and only travel to private API routes.
const guestKey = 'truthsync-guest'
export const guestToken = () => sessionStorage.getItem(guestKey)
export const guestDeadline = () => Number(sessionStorage.getItem('truthsync-expires'))

export async function startSession(signal: AbortSignal) {
  const { token, lifetime } = await request<{ token: string; lifetime: number }>(
    '/api/sessions',
    {},
    signal,
  )
  signal.throwIfAborted()
  sessionStorage.setItem(guestKey, token)
  sessionStorage.setItem('truthsync-expires', String(Date.now() + lifetime * 1000))
}

export function forgetSession() {
  sessionStorage.removeItem(guestKey)
  sessionStorage.removeItem('truthsync-expires')
  sessionStorage.removeItem('truthsync-private')
  window.dispatchEvent(new Event('session-ended'))
}

let token = ''
export function unlock(value: string) {
  token = value
}
export async function request<T>(
  url: string,
  body?: unknown,
  signal?: AbortSignal,
  csv = false,
): Promise<T> {
  const temporary = url.startsWith('/api/temporary/')
  const starting = url === '/api/sessions'
  const bearer = temporary ? guestToken() : null
  if (temporary && !bearer) throw new Error('Start a new workspace to continue.')
  if (showcase && !temporary && !starting) {
    const cached = await (await import('./showcase')).replay(url, body)
    if (cached !== undefined) return cached as T
    if (!body || !['/api/demo/chat', '/api/demo/preview', '/api/sandbox/preview'].includes(url))
      throw new Error('This action is unavailable in the read-only demo.')
    await connected
    signal?.throwIfAborted()
  }
  const headers: Record<string, string> = {}
  if (bearer) headers.Authorization = 'Bearer ' + bearer
  else if (token && !showcase) headers.Authorization = 'Bearer ' + token
  const pdf = body instanceof File
  if (body) headers['Content-Type'] = pdf ? 'application/pdf' : 'application/json'
  const res = await fetch(server + url, {
    method: body ? 'POST' : 'GET',
    signal:
      showcase || temporary || starting
        ? AbortSignal.any([...(signal ? [signal] : []), AbortSignal.timeout(90000)])
        : signal,
    headers,
    body: pdf ? body : JSON.stringify(body),
  }).catch((error) => {
    if ((temporary || starting) && !signal?.aborted)
      throw new Error(
        'Could not reach the private workspace. The server may be waking up. Please retry.',
      )
    if (showcase && !signal?.aborted)
      throw new Error('Live verification is unavailable right now. Retry or choose a sample.')
    throw error
  })
  if (temporary && bearer !== guestToken()) throw new Error('This session has ended.')
  if (!res.ok) {
    if (temporary && res.status === 410) forgetSession()
    if (res.status === 401 && !showcase) window.dispatchEvent(new Event('locked'))
    const { detail } = await res.json().catch(() => ({}))
    throw new Error(
      Array.isArray(detail) ? detail[0].msg : detail || 'Request failed. Please retry.',
    )
  }
  if (!csv && !res.headers.get('content-type')?.includes('application/json'))
    throw new Error('The server is starting. Please retry in a minute.')
  return csv ? (res.blob() as Promise<T>) : res.json()
}
export function useData<T>(url: string, version = 0) {
  const [state, set] = useState<{ url: string; data?: T; error?: string }>({ url: '' })
  useEffect(() => {
    if (!url) return
    const ctrl = new AbortController()
    request<T>(url, undefined, ctrl.signal)
      .then((data) => set({ url, data }))
      .catch((e) => {
        if (!ctrl.signal.aborted) set({ url, error: e.message })
      })
    return () => ctrl.abort()
  }, [url, version])
  return state.url === url ? state : { url }
}
export function useAction() {
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  async function run(task: () => Promise<void>) {
    if (busy) return
    setError('')
    setBusy(true)
    try {
      await task()
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  return { error, busy, run }
}
export const dateLabel = (d: string, year = true) =>
  new Date(d.slice(0, 10) + 'T00:00:00Z').toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: year ? 'numeric' : undefined,
    timeZone: 'UTC',
  })
export function ago(d: string) {
  if (showcase) return dateLabel(d)
  const m = Math.floor((Date.now() - Date.parse(d)) / 60000)
  if (m < 1) return 'Just now'
  if (m < 60) return m + ' min ago'
  if (m < 1440) return Math.floor(m / 60) + ' hr ago'
  return dateLabel(d, false)
}
export function stateOf(doc: Doc, day: string) {
  if (doc.effective > day) return 'Scheduled'
  if (!doc.until || doc.until > day) return 'Active'
  return doc.expires === doc.until ? 'Expired' : 'Superseded'
}
export function download(file: Blob, name: string) {
  const link = document.createElement('a')
  link.href = URL.createObjectURL(file)
  link.download = name
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 1000)
}
