import raw from '../showcase/samples.json?raw'
import type { Check, Result, Summary } from './api'

type Samples = {
  summary: Summary
  history: {
    checks: [number, string, number][]
    events: { id: number; action: string; at: string; detail: string }[]
  }
  results: Record<string, Result>
  timeline: Result[]
  chat: Record<string, { text: string; result: Result }>
  [key: string]: unknown
}
const data: Samples = JSON.parse(raw)
const texts = Object.keys(data.results)
const checks: Check[] = data.history.checks.map(([id, created, index]) => {
  const text = texts[index]
  return {
    id,
    created,
    updated: created,
    text,
    ...data.results[text],
    sample: true,
    reviewed: false,
    previous: null,
    revision: 1,
    as_of: null,
    elapsed: 0,
  }
})

function history(p: URLSearchParams) {
  const q = (p.get('q') || '').toLowerCase()
  const pending = p.get('pending') === 'true'
  const days = Number(p.get('days'))
  const since = Date.parse(data.summary.today) - (days - 1) * 86400000
  const rows = checks.filter(
    (row) =>
      (!pending || row.status !== 'verified') &&
      p.get('changed') !== 'true' &&
      !p.has('run') &&
      (!p.has('status') || row.status === p.get('status')) &&
      (!days || Date.parse(row.created) >= since) &&
      row.text.toLowerCase().includes(q),
  )
  if (pending) {
    const counts = new Map<string, number>()
    rows.forEach((r) => counts.set(r.text, 1 + (counts.get(r.text) || 0)))
    rows.sort((a, b) => a.status.localeCompare(b.status) || counts.get(b.text)! - counts.get(a.text)!)
  }
  if (p.get('export') === 'true') {
    const lines = [
      [
        'ID',
        'Response',
        'Created UTC',
        'As of',
        'Claim',
        'Status',
        'Evidence %',
        'Correction',
        'Citations',
      ],
    ]
    for (const row of rows)
      for (const c of row.claims)
        lines.push([
          String(row.id),
          row.text,
          row.created,
          c.day,
          c.text,
          c.status,
          String(c.confidence),
          c.correction || '',
          c.citations.map((s) => s.title + ' v' + s.version + ' · ' + s.quote).join(' | '),
        ])
    return new Blob(
      [
        '\uFEFF' +
          lines
            .map((line) => line.map((v) => '"' + v.replaceAll('"', '""') + '"').join(','))
            .join('\r\n'),
      ],
      { type: 'text/csv' },
    )
  }
  const start = Number(p.get('offset'))
  return { total: rows.length, rows: rows.slice(start, start + Number(p.get('limit') || 20)) }
}

// Only exact examples can be replayed. Anything else must reach the live verifier.
function sample(body: { text?: string; question?: string; as_of?: string; external?: boolean }) {
  const { text, question, as_of: day } = body
  if (question && !body.external && Object.hasOwn(data.chat, question)) return data.chat[question]
  if (!text || !Object.hasOwn(data.results, text)) return
  if (!day || day === data.summary.today) return data.results[text]
  if (
    text !== data.timeline[0].claims[0].text ||
    !/^\d{4}-\d\d-\d\d$/.test(day) ||
    !Number.isFinite(Date.parse(day)) ||
    new Date(day).toISOString().slice(0, 10) !== day
  )
    return
  const match = data.timeline.filter((r) => r.claims[0].day <= day).at(-1)
  if (match) return { ...match, claims: [{ ...match.claims[0], day }] }
}

export async function replay(url: string, body?: unknown) {
  const { pathname, searchParams: p } = new URL(url, location.origin)
  if (body) return sample(body as Parameters<typeof sample>[0])
  if (pathname === '/api/scenario') return data['tour/' + (p.get('topic') || 'refund')]
  if (pathname === '/api/benchmarks')
    return JSON.parse((await import('../evaluation/results.json?raw')).default)
  const route = pathname.slice('/api/demo/'.length)
  if (route === 'summary') {
    const series = Object.fromEntries(
      Object.entries(data.summary.series).slice(-2 * Number(p.get('days') || 14)),
    )
    return { ...data.summary, series }
  }
  if (route === 'checks') return history(p)
  if (route.startsWith('checks/')) return checks.find((r) => r.id === Number(route.slice(7)))
  if (route === 'events') {
    const id = Number(p.get('check_id')),
      start = Number(p.get('offset'))
    const docs = data.history.events
    const events = checks
      .filter((c) => !id || id === c.id)
      .map((c) => ({
        at: c.created,
        id: docs.length + c.id,
        check_id: c.id,
        detail: c.text,
        action: 'Sample verified',
        snapshot: data.results[c.text],
      }))
    const all = [...events, ...(id ? [] : docs)].sort((a, b) => b.at.localeCompare(a.at) || b.id - a.id)
    return { rows: all.slice(start, start + 30), more: start + 30 < all.length }
  }
  if (Object.hasOwn(data, route)) return data[route]
}
