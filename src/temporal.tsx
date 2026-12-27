import { useEffect, useState } from 'react'
import { ArrowRight, CalendarDays, GitCompare, History, RefreshCw } from 'lucide-react'
import {
  dateLabel,
  labels,
  request,
  useApp,
  useData,
  type Doc,
  type Result,
  type Status,
} from './api'
import { Badge, Heading, Loading, VerifyButton } from './shared'
import { Findings } from './checks'

const sample = 'You can request a refund within 30 days.'
const ordinal = (date: string) => Date.parse(date) / 86400000
const iso = (n: number) => new Date(n * 86400000).toISOString().slice(0, 10)

export function TimeMachine() {
  const { summary, base, space, go } = useApp()
  const [input, edit] = useState(space === 'demo' ? sample : '')
  const [text, submit] = useState(input)
  const dates = summary.documents.flatMap((d) => [d.effective, ...(d.until ? [d.until] : [])])
  const [first, setFirst] = useState(space === 'demo' ? '2026-01-15' : dates.sort()[0] || summary.today)
  const [day, slide] = useState(space === 'demo' ? '2026-12-24' : summary.today)
  const [results, setResults] = useState<Result[]>([])
  const [error, fail] = useState('')
  const [loading, setLoading] = useState(false)
  const max =
    Math.max(...dates.map(ordinal), ordinal(summary.today), ordinal(first || summary.today)) + 1
  const min =
    Math.min(...dates.map(ordinal), ordinal(first || summary.today), ordinal(summary.today)) - 1
  useEffect(() => {
    if (!text || !first || !day) return
    const ctrl = new AbortController()
    setLoading(true)
    fail('')
    const id = setTimeout(
      () =>
        Promise.all(
          [first, day].map((as_of) => request<Result>(base + '/preview', { text, as_of }, ctrl.signal)),
        )
          .then((data) => {
            if (!ctrl.signal.aborted) setResults(data)
          })
          .catch((e) => {
            if (!ctrl.signal.aborted) fail(e.message)
          })
          .finally(() => {
            if (!ctrl.signal.aborted) setLoading(false)
          }),
      150,
    )
    return () => {
      clearTimeout(id)
      ctrl.abort()
    }
  }, [base, day, first, text, summary.documents])
  const sources = new Set(
    results.flatMap((r) => r.claims.flatMap((c) => c.citations.map((s) => s.title))),
  )
  return (
    <>
      <Heading title="Knowledge time machine">
        <button className="btn" onClick={() => go('impact')}>
          <GitCompare />
          Compare versions
        </button>
      </Heading>
      <form
        className="card padded stack"
        onSubmit={(e) => {
          e.preventDefault()
          submit(input.trim())
        }}
      >
        <div className="row">
          <h2>Check one response across time</h2>
          <span className="muted">Read-only preview</span>
        </div>
        <label>
          Assistant response
          <textarea
            value={input}
            onChange={(e) => edit(e.target.value)}
            rows={2}
            maxLength={8000}
            placeholder="Enter a policy claim without a date…"
          />
        </label>
        <div className="row">
          <small>Dates written in the claim override both controls.</small>
          <button className="btn primary" disabled={!input.trim() || loading}>
            <RefreshCw />
            Compare answer
          </button>
        </div>
        <div className="row comparison-dates">
          <label>
            Reference date
            <input type="date" value={first} onChange={(e) => setFirst(e.target.value)} />
          </label>
          <button className="link" type="button" onClick={() => slide(summary.today)}>
            Return to today
          </button>
          <label>
            Comparison date
            <input type="date" value={day} onChange={(e) => slide(e.target.value)} />
          </label>
        </div>
        <label className="scrub">
          <input
            aria-label="Travel through policy dates"
            type="range"
            min={Math.min(min, ordinal(day || summary.today))}
            max={Math.max(max, ordinal(day || summary.today))}
            value={ordinal(day || summary.today)}
            onChange={(e) => slide(iso(+e.target.value))}
          />
          <span className="row">
            <small>{dateLabel(iso(min))}</small>
            <span className="inline">
              <CalendarDays />
              {day && dateLabel(day)}
            </span>
            <small>{dateLabel(iso(max))}</small>
          </span>
        </label>
        <div className="examples">
          {summary.documents
            .filter((d) => sources.has(d.title))
            .reverse()
            .map((d) => (
              <button type="button" key={d.id} onClick={() => slide(d.effective)}>
                {dateLabel(d.effective)} · {d.title} v{d.version}
              </button>
            ))}
        </div>
      </form>
      {input.trim() !== text && (
        <div className="notice">Compare the edited answer to update both dates.</div>
      )}
      {input.trim() === text &&
        text &&
        first &&
        day &&
        (error || loading ? (
          <Loading error={error} />
        ) : (
          <div className="pair">
            {results.map((r, i) => (
              <section key={i} className="card padded stack">
                <div className="row">
                  <h2>{dateLabel(i ? day : first)}</h2>
                  {r.claims.length > 1 && <Badge status={r.status} />}
                </div>
                <Findings result={r} />
              </section>
            ))}
          </div>
        ))}
      {!dates.length && (
        <p className="notice">Add a source to your knowledge base or switch to the demo workspace.</p>
      )}
    </>
  )
}

export type Run = {
  id?: number
  doc_id?: number
  day: string
  state: string
  changed: number
  scanned: number
  valid: number
  conflicts: number
  affected: number
  outdated: number
  pending?: number
  rows?: { id: number; text: string; prior: Status; verdict: Status }[]
}
type Compare = {
  previous: Doc | null
  current: Doc
  diff: [string, string, string][]
  report: Run | null
}

export function UpdateBanner() {
  const { summary, go } = useApp()
  const r = summary.latest
  return (
    <button
      className="notice row update"
      onClick={() => go('impact', r?.doc_id ? 'id=' + r.doc_id : '')}
    >
      <span className="inline">
        <History />
        {r
          ? r.state === 'complete'
            ? r.changed +
              ' results changed · ' +
              r.outdated +
              ' newly outdated · ' +
              r.pending +
              ' awaiting review'
            : 'Re-verification ' + r.state
          : 'See which answers change when a policy is updated.'}
      </span>
      <span className="link">
        Update impact <ArrowRight />
      </span>
    </button>
  )
}

export function Impact() {
  const { summary, base, query, version, go, open } = useApp()
  const [id, select] = useState(
    Number(new URLSearchParams(query).get('id')) || summary.latest?.doc_id || summary.documents[0]?.id,
  )
  const { data, error } = useData<Compare>(id ? base + '/impact/' + id : '', version)
  const [expanded, expand] = useState(false)
  if (!id)
    return (
      <section className="card padded stack">
        <h2>Compare policy versions</h2>
        <p>Publish your first document to track the effect of changes.</p>
        <button className="link" onClick={() => go('knowledge')}>
          Open knowledge base <ArrowRight />
        </button>
      </section>
    )
  const r = data?.report
  const clock = summary.latest && !summary.latest.doc_id ? summary.latest : null
  return (
    <>
      <Heading title="Update impact">
        {summary.role === 'guest' && <VerifyButton />}
        <button className="btn" onClick={() => go('time')}>
          <History />
          Time machine
        </button>
      </Heading>
      {clock && (
        <section className="notice row">
          <b>Scheduled changes · {dateLabel(clock.day)}</b>
          <span>
            {clock.state === 'queued'
              ? 'Rechecking live answers…'
              : clock.changed + ' changed · ' + clock.outdated + ' newly outdated'}
          </span>
          <button
            className="link"
            disabled={!clock.changed}
            onClick={() => go('verifications', 'run=' + clock.id)}
          >
            Inspect results
          </button>
        </section>
      )}
      <section className="card padded stack">
        <label>
          Compare with preceding version
          <select
            value={id}
            onChange={(e) => {
              select(+e.target.value)
              expand(false)
            }}
          >
            {summary.documents.map((d) => (
              <option key={d.id} value={d.id}>
                {d.title} v{d.version} · {dateLabel(d.effective)}
              </option>
            ))}
          </select>
        </label>
        {data ? (
          <div className="pair">
            {[data.previous, data.current].map((d, i) => (
              <article key={i} className="finding">
                {d ? (
                  <>
                    <button className="link" onClick={() => open({ kind: 'document', id: d.id })}>
                      {d.title} v{d.version} <ArrowRight />
                    </button>
                    <small>
                      Effective {dateLabel(d.effective)} · {d.authority}
                    </small>
                    <div className="diff">
                      {data.diff.map(([tag, a, b], n) => (
                        <span key={n}>
                          {tag === 'equal' ? a : i ? <ins>{b}</ins> : <del>{a}</del>}{' '}
                        </span>
                      ))}
                    </div>
                  </>
                ) : (
                  <p className="muted">No previous version</p>
                )}
              </article>
            ))}
          </div>
        ) : (
          <Loading error={error} />
        )}
      </section>
      {r && (
        <section className="card padded stack">
          <div className="row">
            <h2>{r.state === 'preview' ? 'Historical replay' : 'Re-verification report'}</h2>
            <small>
              {dateLabel(r.day)} · {r.state}
            </small>
          </div>
          {r.state === 'preview' && (
            <p className="notice">
              No saved publication report. This simulation compares the {r.scanned} most recent live
              responses with and without this version on its start date. No records changed.
            </p>
          )}
          {r.state === 'queued' ? (
            <Loading />
          ) : (
            <>
              <div className="impact-grid">
                {[
                  [r.scanned, 'Responses checked'],
                  [r.affected, 'Lost verification'],
                  [r.outdated, 'Newly outdated'],
                  [r.valid, 'Still verified'],
                  [r.conflicts, 'New conflicts'],
                  [
                    r.pending ?? r.changed,
                    r.pending === undefined ? 'Changed verdicts' : 'Awaiting review',
                  ],
                ].map(([n, t]) => (
                  <div key={t}>
                    <strong>{n}</strong>
                    <small>{t}</small>
                  </div>
                ))}
              </div>
              <div className="actions">
                <button
                  className="btn primary"
                  disabled={!r.changed}
                  onClick={() => (r.rows ? expand(!expanded) : go('verifications', 'run=' + r.id))}
                >
                  {expanded ? 'Hide' : 'View'} {r.changed} affected{' '}
                  {r.changed === 1 ? 'response' : 'responses'} <ArrowRight />
                </button>
                {!!r.pending && (
                  <button className="btn" onClick={() => go('review', 'run=' + r.id)}>
                    Review changes
                  </button>
                )}
              </div>
            </>
          )}
          {expanded &&
            r.rows?.map((row) => (
              <button
                className="version row"
                key={row.id}
                onClick={() => open({ kind: 'check', id: row.id })}
              >
                <span className="line">{row.text}</span>
                <small>
                  {labels[row.prior]} → {labels[row.verdict]}
                </small>
              </button>
            ))}
        </section>
      )}
    </>
  )
}
