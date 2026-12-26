import { useState, type FormEvent } from 'react'
import {
  ArrowRight,
  CalendarDays,
  Check as CheckIcon,
  ChevronRight,
  FileText,
  History as HistoryIcon,
  Search,
  Sparkles,
  Upload,
  WandSparkles,
} from 'lucide-react'
import {
  ago,
  dateLabel,
  labels,
  request,
  statuses,
  useAction,
  useApp,
  useData,
  type Check,
  type Events,
  type History,
  type Result,
} from './api'
import {
  Badge,
  ErrorText,
  Evidence,
  Export,
  Heading,
  Loading,
  Modal,
  Pager,
  VerifyButton,
} from './shared'

export function CheckTable({ rows }: { rows: Check[] }) {
  const { open } = useApp()
  if (!rows.length)
    return (
      <div className="empty">
        No matching verifications. Try a different filter or verify a new response.
      </div>
    )
  return (
    <div className="scroll">
      <table className="checks">
        <thead>
          <tr>
            <th>AI response</th>
            <th>Status</th>
            <th>Evidence</th>
            <th>Source</th>
            <th>Checked</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => {
            const claim = r.claims.find((c) => c.status === r.status)!
            const src = claim.citations[0]
            return (
              <tr key={r.id} onClick={() => open({ kind: 'check', id: r.id })}>
                <td>
                  <button className="line response-text" title={r.text}>
                    {r.text}
                  </button>
                  {r.as_of && <small>Pinned to {dateLabel(r.as_of)}</small>}
                </td>
                <td>
                  <Badge status={r.status} />
                </td>
                <td>
                  <span className="confidence" title="Mean evidence strength for resolved claims">
                    <span>
                      <i style={{ width: r.confidence + '%' }} />
                    </span>
                    {r.confidence}%
                  </span>
                  {r.claims.length > 1 && <small>{r.coverage}% coverage</small>}
                </td>
                <td>
                  <div className="source">
                    {src ? (
                      <>
                        <FileText />
                        <span className="line" title={src.title}>
                          {src.title}
                        </span>
                        <b>v{src.version}</b>
                      </>
                    ) : (
                      'No source'
                    )}
                  </div>
                </td>
                <td title={new Date(r.updated).toLocaleString()}>{ago(r.updated)}</td>
                <td>
                  <ChevronRight />
                </td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}

export function HistoryPage({ review = false }: { review?: boolean }) {
  const { base, version, query, summary } = useApp()
  const params = new URLSearchParams(query)
  const [status, setStatus] = useState(params.get('status') || '')
  const [search, setSearch] = useState('')
  const [range, setRange] = useState(params.get('days') || '')
  const [changed, setChanged] = useState(params.has('changed'))
  const [page, setPage] = useState(0)
  const filters = new URLSearchParams({ q: search, changed: String(changed), pending: String(review) })
  if (params.has('run')) filters.set('run', params.get('run')!)
  if (status) filters.set('status', status)
  if (range) filters.set('days', range)
  const { data, error } = useData<History>(base + '/checks?' + filters + '&offset=' + page * 20, version)
  return (
    <>
      <Heading title={review ? 'Review queue' : 'Verifications'}>
        <Export query={filters.toString()} />
        {!review && <VerifyButton />}
      </Heading>
      <section className="card">
        {params.has('run') && (
          <p className="notice">Showing changes from publication #{params.get('run')}</p>
        )}
        <div className="controls" onChange={() => setPage(0)}>
          <label className="search">
            <Search />
            <input
              aria-label="Search responses"
              maxLength={200}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search responses…"
            />
          </label>
          <select aria-label="Filter status" value={status} onChange={(e) => setStatus(e.target.value)}>
            <option value="">All statuses</option>
            {statuses
              .filter((s) => !review || s !== 'verified')
              .map((s) => (
                <option key={s} value={s}>
                  {labels[s]}
                </option>
              ))}
          </select>
          <select aria-label="Filter time" value={range} onChange={(e) => setRange(e.target.value)}>
            <option value="">All time</option>
            {[7, 14, 30].map((n) => (
              <option key={n} value={n}>
                Last {n} days
              </option>
            ))}
          </select>
          <label className="inline">
            <input type="checkbox" checked={changed} onChange={(e) => setChanged(e.target.checked)} />
            Changed results
          </label>
        </div>
        {data ? (
          <>
            <CheckTable rows={data.rows} />
            <Pager page={page} more={data.total > (page + 1) * 20} set={setPage} />
          </>
        ) : (
          <Loading error={error} />
        )}
      </section>
      <p className="muted">
        {data?.total.toLocaleString() ?? '…'} matching responses · {summary.total.toLocaleString()}{' '}
        processed overall.{' '}
        {review
          ? 'Open a response to review evidence or approve a correction.'
          : 'Evidence strength averages resolved claims. Coverage shows the share that could be assessed.'}
      </p>
    </>
  )
}

const examples = [
  ['Refund window', 'You can request a refund within 30 days.'],
  [
    'Mixed claims',
    'Standard shipping takes 5 business days. The free trial lasts 60 days. Gift cards never expire.',
  ],
  ['Historical', 'In January 2026, you can request a refund within 30 days.'],
]

export function Verify() {
  const { space, base, summary, open, refresh } = useApp()
  const [bulk, setBulk] = useState(false)
  const [input, set] = useState('')
  const [day, setDay] = useState('')
  const { busy, error, run } = useAction()
  function submit(e: FormEvent) {
    e.preventDefault()
    run(async () => {
      const as_of = day || null
      if (summary.role === 'visitor') {
        const result = await request<Result>(base + '/preview', { text: input, as_of })
        open({ kind: 'snapshot', result })
        return
      }
      if (bulk) {
        const responses = input
          .split(/\r?\n/)
          .map((r) => r.trim())
          .filter(Boolean)
        const rows = await request<Check[]>(base + '/batch', { responses, as_of })
        open({ kind: 'batch', rows })
      } else {
        const row = await request<Check>(base + '/verify', { text: input, as_of })
        open({ kind: 'check', id: row.id })
      }
      refresh()
    })
  }
  return (
    <Modal title="Verify response">
      <form onSubmit={submit} className="stack">
        <div className="tabs">
          {(summary.role === 'visitor'
            ? ['Preview only']
            : ['Single response', 'Bulk verification']
          ).map((t, i) => (
            <button
              key={t}
              type="button"
              className={bulk === !!i ? 'active' : ''}
              onClick={() => setBulk(!!i)}
            >
              {t}
            </button>
          ))}
        </div>
        {space === 'demo' && (
          <div className="examples">
            <span>
              <Sparkles /> Try a sample
            </span>
            {(bulk ? [['Sample batch', examples.map((e) => e[1]).join('\n')]] : examples).map(
              ([name, text]) => (
                <button
                  type="button"
                  key={name}
                  onClick={() => {
                    set(text)
                    setDay('')
                  }}
                >
                  {name}
                </button>
              ),
            )}
          </div>
        )}
        {!summary.documents.length && (
          <div className="notice">
            No knowledge sources yet.{' '}
            {['admin', 'guest'].includes(summary.role) && (
              <button type="button" className="link" onClick={() => open({ kind: 'upload' })}>
                Add a document
              </button>
            )}
          </div>
        )}
        <label>
          {bulk
            ? 'Responses · one per line, up to ' + (summary.role === 'guest' ? 10 : 100)
            : 'AI-generated response'}
          <textarea
            rows={6}
            required
            maxLength={bulk ? 800000 : 8000}
            value={input}
            onChange={(e) => set(e.target.value)}
            placeholder="Paste your AI assistant’s response here…"
          />
        </label>
        {summary.role === 'guest' && (
          <small>
            Up to 5 claims and 2,000 characters per answer · {25 - summary.total} saved answers
            remaining
          </small>
        )}
        {bulk && (
          <label className="file">
            <Upload /> Import a text file
            <input
              type="file"
              accept=".txt"
              onChange={(e) => {
                const file = e.target.files?.[0]
                if (file)
                  run(async () => {
                    if (file.size > 800000) throw Error('Maximum import size is 800 KB.')
                    set(await file.text())
                  })
              }}
            />
          </label>
        )}
        <label>
          Verify as of
          <div className="date-row">
            <CalendarDays />
            <input
              type="date"
              aria-label="As of date"
              value={day}
              onChange={(e) => setDay(e.target.value)}
            />
            <button type="button" className={day ? 'link' : 'muted'} onClick={() => setDay('')}>
              Use live date
            </button>
          </div>
        </label>
        <small>
          {day ? 'Pinned to ' + dateLabel(day) + '.' : 'Live checks follow policy updates.'} Dates stated
          in the response take precedence.
        </small>
        <ErrorText error={error} />
        <button className="btn primary" disabled={busy || !input.trim()}>
          {busy ? 'Verifying…' : bulk ? 'Verify batch' : 'Verify response'} <ArrowRight />
        </button>
      </form>
    </Modal>
  )
}

export function Findings({
  result,
  corrections = true,
}: {
  result: Result
  corrections?: boolean
}) {
  const { open } = useApp()
  return (
    <div className="stack">
      {result.claims.length > 1 && (
        <div className="notice">
          {result.claims.filter((c) => c.status !== 'unsupported').length} of {result.claims.length}{' '}
          claims assessed ·{' '}
          {result.coverage ??
            Math.round(
              (100 * result.claims.filter((c) => c.status !== 'unsupported').length) /
                result.claims.length,
            )}
          % coverage
        </div>
      )}
      {result.claims.map((c, i) => (
        <article className={'finding ' + c.status} key={i}>
          <div className="row">
            <Badge status={c.status} />
            <small>
              {c.confidence}% evidence strength · {dateLabel(c.day)}
            </small>
          </div>
          <p>
            <ChangedPhrase text={c.text} replacement={c.correction} />
          </p>
          <p className="muted">{c.reason}</p>
          {c.conflict && (
            <p className="notice">Sources disagree. Check their authority and effective dates.</p>
          )}
          {corrections && c.correction && (
            <div className="correction">
              <span>
                <WandSparkles />
                Suggested correction
              </span>
              {c.correction}
            </div>
          )}
          {c.citations.map((s, j) => (
            <Evidence key={j} source={s} />
          ))}
          <details className="why">
            <summary>Why this verdict?</summary>
            <ol>
              <li>
                Checked the claim against policies in effect on {dateLabel(c.day)}
                {c.explicit_date ? ' using the date in the text' : ''}.
              </li>
              {c.matched !== undefined && (
                <li>
                  Found {c.matched} current matches. Examined {c.examined} distinct passages by
                  authority.
                </li>
              )}
              {c.citations.map((s, j) => (
                <li key={j}>
                  {s.historical ? 'Historical match' : s.authority + ' source'} · {s.title} v{s.version},
                  statement {s.sentence}.
                </li>
              ))}
              <li>{c.reason}</li>
            </ol>
          </details>
        </article>
      ))}
      <button className="link compact" onClick={() => open({ kind: 'help' })}>
        How is evidence strength calculated?
      </button>
    </div>
  )
}

function ChangedPhrase({ text, replacement }: { text: string; replacement: string | null }) {
  if (!replacement) return <mark>{text}</mark>
  const words = text.split(/(\s+)/)
  const source = new Set(replacement.toLowerCase().split(/[^\p{L}\d]+/u))
  const missing = words.map((w) => w.match(/[\p{L}\d]+/gu)?.some((t) => !source.has(t.toLowerCase())))
  if (!missing.some(Boolean)) return <mark>{text}</mark>
  return <>{words.map((w, i) => (missing[i] ? <mark key={i}>{w}</mark> : w))}</>
}

export function Detail({ id }: { id: number }) {
  const { base, version, refresh, go, summary } = useApp()
  const { data: r, error } = useData<Check>(base + '/checks/' + id, version)
  const [edit, setEdit] = useState<string | null>(null)
  const action = useAction()
  function review(correction: string | null) {
    action.run(async () => {
      await request(base + '/checks/' + id + '/review', { revision: r!.revision, correction })
      setEdit(null)
      refresh(correction ? 'Correction approved and verified' : 'Review recorded')
    })
  }
  return (
    <Modal title={'Verification #' + id}>
      {r ? (
        <div className="stack">
          <div className="row muted">
            <span>
              {r.as_of ? 'Pinned · ' + dateLabel(r.as_of) : 'Live verification'} · {r.claims.length}{' '}
              claim{r.claims.length !== 1 ? 's' : ''}
            </span>
            <button className="link" onClick={() => go('audit', 'check_id=' + id)}>
              <HistoryIcon /> History
            </button>
          </div>
          {r.previous && (
            <div className="notice">
              Previous verdict: {labels[r.previous]} · Updated {ago(r.updated)}
            </div>
          )}
          <Findings result={r} />
          {r.reviewed ? (
            <span className="positive inline">
              <CheckIcon />
              Reviewed
            </span>
          ) : (
            ['admin', 'reviewer', 'guest'].includes(summary.role) &&
            r.status !== 'verified' && (
              <>
                {edit !== null && (
                  <label>
                    Corrected response
                    <textarea
                      rows={4}
                      value={edit}
                      onChange={(e) => setEdit(e.target.value)}
                      maxLength={8000}
                    />
                  </label>
                )}
                <ErrorText error={action.error} />
                <div className="actions">
                  {edit === null ? (
                    <>
                      <button className="btn" disabled={action.busy} onClick={() => review(null)}>
                        Mark reviewed
                      </button>
                      <button
                        className="btn primary"
                        onClick={() => setEdit(r.claims.map((c) => c.correction || c.text).join(' '))}
                      >
                        Review correction
                      </button>
                    </>
                  ) : (
                    <>
                      <button className="btn" onClick={() => setEdit(null)}>
                        Cancel
                      </button>
                      <button
                        className="btn primary"
                        disabled={action.busy || !edit.trim()}
                        onClick={() => review(edit)}
                      >
                        Approve &amp; recheck
                      </button>
                    </>
                  )}
                </div>
              </>
            )
          )}
          <small>
            {r.sample ? 'Sample submission' : r.elapsed.toFixed(2) + ' ms processing'} ·{' '}
            {new Date(r.updated).toLocaleString()}
          </small>
        </div>
      ) : (
        <Loading error={error} />
      )}
    </Modal>
  )
}

export function Audit() {
  const { base, open, version, query, go } = useApp()
  const [page, set] = useState(0)
  const id = new URLSearchParams(query).get('check_id')
  const { data, error } = useData<Events>(
    base + '/events?offset=' + page * 30 + (id ? '&check_id=' + encodeURIComponent(id) : ''),
    version,
  )
  return (
    <>
      <Heading title={id ? 'History for #' + id : 'Audit log'}>
        {id && (
          <button className="btn" onClick={() => go('audit')}>
            All events
          </button>
        )}
      </Heading>
      <section className="card list">
        {data ? (
          <>
            {data.rows.map((r) => (
              <div key={r.id} className="list-row">
                <HistoryIcon />
                <div className="grow">
                  <b>{r.action}</b>
                  {r.actor && <small> · {r.actor}</small>}
                  <p>{r.detail}</p>
                  <small>{new Date(r.at).toLocaleString()}</small>
                </div>
                <div className="actions">
                  {r.snapshot && (
                    <button
                      className="link"
                      onClick={() => open({ kind: 'snapshot', result: r.snapshot! })}
                    >
                      Snapshot
                    </button>
                  )}
                  {r.check_id && (
                    <button className="btn" onClick={() => open({ kind: 'check', id: r.check_id! })}>
                      #{r.check_id}
                    </button>
                  )}
                </div>
              </div>
            ))}
            {!data.rows.length && (
              <div className="empty">Document and response updates will appear here.</div>
            )}
            <Pager page={page} set={set} more={data.more} />
          </>
        ) : (
          <Loading error={error} />
        )}
      </section>
    </>
  )
}
