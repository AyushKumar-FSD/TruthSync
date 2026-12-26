import { useState } from 'react'
import { guideUrl } from './own-documents'
import { ArrowRight, Check, Copy, Download, History, RefreshCw, ShieldCheck } from 'lucide-react'
import {
  dateLabel,
  download,
  labels,
  statuses,
  request,
  showcase,
  useAction,
  useApp,
  useData,
  type Result,
  type Status,
} from './api'
import { Findings } from './checks'
import { Heading, Loading, Modal } from './shared'

const methods = {
  truthsync: 'Hybrid',
  keyword: 'Keyword',
  semantic: 'Semantic',
  dated: 'Date-aware baseline',
  baseline: 'Undated baseline',
}
type Method = keyof typeof methods
type Scores = {
  accuracy: number
  meanMs: number
  warmMs: number
  outdated: { accuracy: number; precision: number | null; recall: number | null; f1: number | null }
  contradiction: { accuracy: number }
  falselyVerified: number
  negatives: number
  citations: number
  correctCitations: number
}
type Sample = Record<Method, Status> & {
  text?: string
  key?: string
  genre?: string
  label: Status
  date: string
}
type Suite = Record<Method, Scores> & { cases: Sample[]; documents: number }
type Report = Suite & {
  challenge: Suite
  independent: Suite
  library: Suite
  at: string
  platform: string
  impact: { initial: number; remaining: number }
  scale: { rows: number; unique: number; ms: number; changed: number }[]
  load: {
    clients: number
    requests: number
    errors: number
    rps: number
    p95: number
    mean: number
  }[]
}
const pct = (v: number | null) => (v == null ? '—' : (v * 100).toFixed(1) + '%')
const datasets = {
  challenge: 'Policy challenge',
  independent: 'MultiNLI',
  library: 'Library policies',
  dev: 'Development',
}
export function Benchmarks() {
  const { data: r, error } = useData<Report | null>('/api/benchmarks')
  const { summary } = useApp()
  const [dataset, select] = useState<keyof typeof datasets>('challenge')
  const [method, choose] = useState<Method>('truthsync')
  const [pair, filter] = useState('')
  const [count, limit] = useState(8)
  if (r === null)
    return (
      <section className="card padded">
        Run <code>npm run benchmark</code> to generate the report.
      </section>
    )
  if (!r) return <Loading error={error} />
  const suite = dataset === 'dev' ? r : r[dataset]
  const general = dataset === 'independent'
  const cases = suite.cases
  const scores = suite[method]
  const rows = cases.filter((c) => (pair ? c.label + '-' + c[method] === pair : c[method] !== c.label))
  function reset() {
    filter('')
    limit(8)
  }
  return (
    <>
      <Heading title="Benchmarks">
        <button
          className="btn"
          onClick={() =>
            download(
              new Blob([JSON.stringify(r, null, 2)], { type: 'application/json' }),
              'truthsync-results.json',
            )
          }
        >
          <Download />
          Raw results
        </button>
      </Heading>
      <section className="card padded stack">
        <div className="row">
          <h2>Verification quality</h2>
          <select
            aria-label="Evaluation dataset"
            value={dataset}
            onChange={(e) => {
              select(e.target.value as keyof typeof datasets)
              reset()
            }}
          >
            {Object.entries(datasets).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
        </div>
        <p className="muted">
          {cases.length} cases ·{' '}
          {general
            ? 'Independent general inference labels across five genres. Each hypothesis has one premise. There are no historical versions.'
            : suite.documents +
              ' document versions · ' +
              (dataset === 'challenge'
                ? 'Template-generated boundary dates, paraphrases, exceptions and conflicting sources.'
                : 'Project-authored regression examples.')}
        </p>
        <div className="bench-scroll">
          <table>
            <thead>
              <tr>
                <th>Method</th>
                <th>Accuracy</th>
                <th>False verifications</th>
                <th>Cache cleared</th>
                <th>Repeated</th>
              </tr>
            </thead>
            <tbody>
              {(Object.keys(methods) as Method[]).map((k) => (
                <tr key={k} className={k === method ? 'chosen' : ''}>
                  <td>
                    <button
                      className="link"
                      aria-pressed={k === method}
                      onClick={() => {
                        choose(k)
                        reset()
                      }}
                    >
                      {methods[k]}
                    </button>
                  </td>
                  <td>{pct(suite[k].accuracy)}</td>
                  <td>
                    {suite[k].falselyVerified} / {suite[k].negatives}
                  </td>
                  <td>{suite[k].meanMs} ms</td>
                  <td>{suite[k].warmMs} ms</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <small>
          Choose a method to inspect it below. Both baselines use the top keyword hit and MiniLM. The
          dated baseline also checks the prior policy. Times are means with models loaded. False
          verifications are counted among claims that should not be verified.
        </small>
        <h3>{methods[method]} · per-class scores</h3>
        <div className="impact-grid">
          {!general &&
            (
              [
                ['Accuracy', scores.outdated.accuracy],
                ['Precision', scores.outdated.precision],
                ['Recall', scores.outdated.recall],
                ['F1', scores.outdated.f1],
              ] as const
            ).map(([k, n]) => (
              <div key={k}>
                <strong>{pct(n)}</strong>
                <small>Outdated · {k}</small>
              </div>
            ))}
          <div>
            <strong>{pct(scores.contradiction.accuracy)}</strong>
            <small>Contradiction accuracy</small>
          </div>
          {!!scores.citations && (
            <div>
              <strong>
                {scores.correctCitations}/{scores.citations}
              </strong>
              <small>Correct source versions</small>
            </div>
          )}
        </div>
      </section>
      <section className="card padded stack">
        <div className="row">
          <h2>Confusion matrix</h2>
          <button className="link" onClick={reset}>
            Show errors only
          </button>
        </div>
        <small>
          Rows show expected labels. Columns show predictions. Select a count to inspect the cases.
        </small>
        <div className="bench-scroll">
          <table className="matrix">
            <thead>
              <tr>
                <th>Expected ↓</th>
                {statuses.map((k) => (
                  <th key={k}>{labels[k]}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {statuses.map((a) => (
                <tr key={a}>
                  <th>{labels[a]}</th>
                  {statuses.map((b) => {
                    const n = cases.filter((c) => c.label === a && c[method] === b).length
                    return (
                      <td key={b}>
                        <button
                          aria-label={labels[a] + ' predicted ' + labels[b] + ', ' + n}
                          disabled={!n}
                          aria-pressed={pair === a + '-' + b}
                          className={a === b ? 'right' : 'wrong'}
                          onClick={() => {
                            filter(a + '-' + b)
                            limit(8)
                          }}
                        >
                          {n}
                        </button>
                      </td>
                    )
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <h3>
          {rows.length} {pair ? 'selected cases' : 'errors'}
        </h3>
        {rows.slice(0, count).map((c, i) => (
          <div className="version" key={i}>
            <div>{c.text || c.genre + ' · MultiNLI pair ' + c.key}</div>
            <small>
              {!general && dateLabel(c.date) + ' · '}Expected {labels[c.label]} → predicted{' '}
              {labels[c[method]]}
            </small>
          </div>
        ))}
        {count < rows.length && (
          <button className="link" onClick={() => limit(count + 20)}>
            Show more
          </button>
        )}
      </section>
      <section className="card padded stack">
        <h2>Policy changes and recovery</h2>
        <p>
          After four updates, {r.impact.initial} previously verified answers became outdated. After
          applying and verifying suggested corrections, {r.impact.remaining} remained outdated in this
          scripted replay.
        </p>
        <div className="bench-scroll">
          <table>
            <thead>
              <tr>
                <th>Stored responses</th>
                <th>Unique texts</th>
                <th>Changed</th>
                <th>Recheck time</th>
              </tr>
            </thead>
            <tbody>
              {r.scale.map((l) => (
                <tr key={l.rows + '-' + l.unique}>
                  <td>{l.rows}</td>
                  <td>{l.unique}</td>
                  <td>{l.changed}</td>
                  <td>{l.ms} ms</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <small>
          In-memory SQLite with within-run reuse. The final row combines the four policies into 100
          distinct four-claim responses.
        </small>
      </section>
      <section className="card padded stack">
        <h2>Concurrent API requests</h2>
        <p className="muted">
          {dateLabel(r.at)} · {r.platform} · Loopback, warm caches, one server process
        </p>
        <div className="bench-scroll">
          <table>
            <thead>
              <tr>
                {['Clients', 'Requests', 'Errors', 'Requests/s', 'Mean ms', 'p95 ms'].map((s) => (
                  <th key={s}>{s}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {r.load.map((l) => (
                <tr key={l.clients}>
                  {[l.clients, l.requests, l.errors, l.rps, l.mean, l.p95].map((n, i) => (
                    <td key={i}>{n ?? '—'}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <small>
          This workspace has {summary.documents.length} document versions and {summary.total} saved
          responses.{' '}
          {summary.latency !== null &&
            summary.latency.toFixed(2) + ' ms mean processing time excluding samples.'}
        </small>
      </section>
    </>
  )
}

export function Demo() {
  const [topic, pick] = useState('refund')
  const { data: r, error } = useData<{
    before: Result
    after: Result
    pinned: Result
    changed: number
    corrected: Result
  }>('/api/scenario?topic=' + topic)
  const [step, set] = useState(0)
  const { open } = useApp()
  return (
    <Modal title="60-second tour">
      <div className="row">
        <select
          aria-label="Tour scenario"
          value={topic}
          onChange={(e) => {
            pick(e.target.value)
            set(0)
          }}
        >
          <option value="refund">Retail · Refunds</option>
          <option value="shipping">Logistics · Shipping</option>
          <option value="leave">HR · Leave allowance</option>
          <option value="spanish">Spanish · Devoluciones (experimental)</option>
        </select>
        <button
          className="link"
          onClick={() => {
            pick('refund')
            set(0)
          }}
        >
          Reset tour
        </button>
      </div>
      {r ? (
        <div className="stack">
          <small>
            Step {step + 1} of 3 ·{' '}
            {step === 0
              ? 'Check the original answer'
              : step === 1
                ? 'Compare the live and historical verdicts'
                : 'Inspect the new evidence'}
          </small>
          <div className="steps">
            {['January 2026', 'December 2026', 'Correction'].map((s, i) => (
              <button key={s} className={step === i ? 'active' : ''} onClick={() => set(i)}>
                {s}
              </button>
            ))}
          </div>
          <h2>
            {['Verify the original policy', 'The policy changes', 'Verify the corrected answer'][step]}
          </h2>
          <p>
            {
              [
                'Two answers were verified against v1. One follows the live policy. The other is pinned to January 15.',
                'Publishing v2 changed ' +
                  r.changed +
                  ' of 2 checks. The live answer is now outdated. The January answer remains ' +
                  labels[r.pinned.status].toLowerCase() +
                  '.',
                'The revised answer now matches the active document. Reviewers can approve corrections from the review queue.',
              ][step]
            }
          </p>
          <Findings result={[r.before, r.after, r.corrected][step]} />
          <button
            className="btn primary"
            onClick={() => (step === 2 ? open({ kind: 'verify' }) : set(step + 1))}
          >
            {step === 0 ? <RefreshCw /> : step === 1 ? <ShieldCheck /> : <ArrowRight />}
            {['Publish v2 & recheck', 'Apply correction', 'Verify a response'][step]}
          </button>
          <small>
            {showcase
              ? 'This tour replays results from an isolated sample database.'
              : 'This example runs in an isolated database. Your saved responses stay unchanged.'}
          </small>
        </div>
      ) : (
        <Loading error={error} />
      )}
    </Modal>
  )
}

export function Help() {
  const { open, summary } = useApp()
  return (
    <Modal title="Help & methodology">
      <div className="stack prose">
        <h3>Getting started</h3>
        <p>
          Switch to <strong>My workspace</strong>. In Knowledge base, add your own document and
          publish it. Then choose Verify response to check an answer against your sources.
        </p>
        {['guest', 'visitor'].includes(summary.role) && (
          <p>
            Private workspaces last up to 30 minutes. Export results before leaving. For permanent
            storage and scanned PDFs, run TruthSync locally.
          </p>
        )}
        <p>
          <a className="link" href={guideUrl} target="_blank" rel="noreferrer">
            Open the illustrated guide (PDF)
          </a>
        </p>
        <h3>What counts as evidence?</h3>
        <p>
          TruthSync uses multilingual retrieval and an English inference model. The Spanish tour
          demonstrates exact and numeric comparisons. A verified claim matches active evidence. Outdated
          claims match an older version and conflict with its replacement. Contradictions disagree with
          active evidence. Unsupported claims need more evidence.
        </p>
        <h3>Evidence strength and coverage</h3>
        <p>
          The score combines model or rule strength, word overlap and authority. It measures evidence
          strength. Coverage counts claims with a conclusive verdict. Unresolved claims do not dilute the
          mean strength. Human review matters for exceptions, complex wording and quantities.
        </p>
        <h3>Dates and updates</h3>
        <p>
          Effective dates start at midnight UTC. Expiration dates are exclusive. An explicit date such as
          “In January 2026” uses the first day of the month. Save each policy version under the same
          title. New versions recheck responses and preserve earlier verdicts in the audit log.
        </p>
        <button className="btn" onClick={() => open({ kind: 'demo' })}>
          <History />
          Explore the policy demo
        </button>
      </div>
    </Modal>
  )
}

export function API() {
  const base = '/api/workspace'
  const [text, change] = useState('You can request a refund within 30 days.')
  const [day, choose] = useState('2026-12-24')
  const [result, show] = useState<Result>()
  const { run, error, busy } = useAction()
  const [copied, set] = useState(false)
  const snippet =
    'const response = await fetch("' +
    (showcase ? 'https://your-truthsync-host.example' : location.origin) +
    base +
    '/verify", {\n  method: "POST",\n  headers: {\n    "Content-Type": "application/json",\n    "Authorization": "Bearer " + process.env.TRUTHSYNC_VERIFY_KEY\n  },\n  body: JSON.stringify({\n    text: "You can request a refund within 30 days.",\n    as_of: "2026-12-24"\n  })\n})\nif (!response.ok) throw new Error(await response.text())\nconst { status, claims } = await response.json()'
  return (
    <>
      <Heading title="API access" />
      <section className="card padded stack">
        <div className="row">
          <h2>Run a sandbox request</h2>
          <code>POST /api/sandbox/preview</code>
        </div>
        <p className="muted">
          {showcase
            ? 'This sandbox uses sample policies. Edit the claim to send a live request.'
            : 'Runs against demo policies without saving a response.'}{' '}
          Change the date to January 2026 and compare.
        </p>
        <label>
          Request text
          <textarea
            rows={2}
            value={text}
            onChange={(e) => {
              change(e.target.value)
              show(undefined)
            }}
          />
        </label>
        <div className="actions">
          <input
            type="date"
            aria-label="Sandbox date"
            value={day}
            onChange={(e) => {
              choose(e.target.value)
              show(undefined)
            }}
          />
          <button
            disabled={!text.trim() || !day || busy}
            className="btn primary"
            onClick={() =>
              run(async () => show(await request<Result>('/api/sandbox/preview', { text, as_of: day })))
            }
          >
            Send request
          </button>
        </div>
        {error && <p className="error">{error}</p>}
        {result && <pre>{JSON.stringify(result, null, 2)}</pre>}
      </section>
      <section className="card padded stack prose">
        <h2>Verify a chatbot response</h2>
        <p>
          This integration requires a self-hosted server. Each request saves the result in its
          permanent workspace. Omit <code>as_of</code> to follow the live policy.
        </p>
        <div className="row">
          <b>JavaScript · Node.js</b>
          <button
            className="btn"
            onClick={async () => {
              await navigator.clipboard.writeText(snippet)
              set(true)
            }}
          >
            {copied ? <Check /> : <Copy />}
            {copied ? 'Copied' : 'Copy'}
          </button>
        </div>
        <pre>{snippet}</pre>
        <p>
          Each claim includes a verdict, its effective date, confidence, a reason, citations and any
          proposed correction.
        </p>
      </section>
      <section className="card padded stack prose">
        <h2>Workspace endpoints</h2>
        {[
          'POST /verify',
          'POST /batch',
          'POST /preview',
          'POST /chat',
          'GET /impact/{doc_id}',
          'POST /checks/{id}/review',
          'POST /documents',
          'GET /checks',
          'GET /summary',
          'GET /events',
        ].map((route) => (
          <code key={route}>{route.replace(' ', ' ' + base)}</code>
        ))}
        <p>
          For bulk requests, send an array of up to 100 strings in <code>responses</code>. Full
          schema at <code>/api/openapi.json</code>.
        </p>
        <h3>Access control</h3>
        <p>
          Loopback access works without a key by default. Configure named admin, reviewer and
          developer keys with <code>TRUTHSYNC_USERS</code> or set <code>TRUTHSYNC_KEY</code> for
          administrators. For external chatbots, also set a distinct{' '}
          <code>TRUTHSYNC_VERIFY_KEY</code>. That key can only submit verifications and batches in
          My workspace. Keep keys in the backend and use HTTPS before remote use.
        </p>
      </section>
    </>
  )
}
