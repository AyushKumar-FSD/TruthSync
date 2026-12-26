import { useState } from 'react'
import { OwnDocuments } from './own-documents'
import { UpdateBanner } from './temporal'
import {
  ArrowDownRight,
  ArrowRight,
  ArrowUpRight,
  CalendarDays,
  ChevronDown,
  CircleCheck,
  CircleX,
  Clock3,
  ScanLine,
  Info,
} from 'lucide-react'
import {
  dateLabel,
  labels,
  statuses,
  useApp,
  useData,
  type Counts,
  type History,
  type Status,
} from './api'
import { Heading, Loading, VerifyButton } from './shared'
import { CheckTable } from './checks'

const sum = (values: number[]) => values.reduce((a, b) => a + b, 0)
const total = (row: Counts) => sum(Object.values(row))
const percent = (n: number, d: number) => (d ? Math.round((1000 * n) / d) / 10 : 0)

function path(values: number[], max: number, width: number, height: number) {
  const step = width / (values.length - 1)
  const y = values.map((v) => height * (1 - v / max))
  // Smooth the curve without overshooting local peaks.
  const slopes = y.map((v, i) => ((y[i + 1] - v) * (v - y[i - 1]) > 0 ? (y[i + 1] - y[i - 1]) / 6 : 0))
  return (
    'M0 ' +
    y[0] +
    y
      .slice(1)
      .map(
        (v, i) =>
          ' C' +
          [
            (i + 0.35) * step,
            y[i] + slopes[i],
            (i + 0.65) * step,
            v - slopes[i + 1],
            (i + 1) * step,
            v,
          ].join(' '),
      )
      .join('')
  )
}

function Spark({ values, name }: { values: number[]; name: string }) {
  const min = Math.min(...values)
  const d = path(
    values.map((v) => v - min),
    Math.max(1, Math.max(...values) - min),
    100,
    30,
  )
  return (
    <svg className="spark" viewBox="0 -2 100 41" preserveAspectRatio="none" aria-hidden="true">
      <defs>
        <linearGradient id={name} x2="0" y2="1">
          <stop stopColor="currentColor" stopOpacity=".24" />
          <stop offset="1" stopColor="currentColor" stopOpacity="0" />
        </linearGradient>
      </defs>
      <path d={d + ' V39 H0 Z'} fill={'url(#' + name + ')'} />
      <path
        d={d}
        stroke="currentColor"
        strokeWidth="1.8"
        fill="none"
        strokeLinecap="round"
        vectorEffect="non-scaling-stroke"
      />
    </svg>
  )
}

function Metrics({ current, previous }: { current: Counts[]; previous: Counts[] }) {
  const { days, go } = useApp()
  const cards = [
    { title: 'Total verifications', name: 'total', icon: ScanLine, value: total },
    { title: 'Verified', name: 'verified', icon: CircleCheck, value: (r: Counts) => r.verified },
    { title: 'Outdated', name: 'outdated', icon: Clock3, value: (r: Counts) => r.outdated },
    {
      title: 'Contradictions',
      name: 'contradiction',
      icon: CircleX,
      value: (r: Counts) => r.contradiction,
    },
  ]
  return (
    <div className="metrics">
      {cards.map(({ title, icon: Icon, name, value }) => {
        const values = current.map(value),
          n = sum(values),
          old = sum(previous.map(value))
        const change = percent(n - old, old)
        const Up = change >= 0 ? ArrowUpRight : ArrowDownRight
        const better = name === 'outdated' || name === 'contradiction' ? change <= 0 : change >= 0
        return (
          <button
            key={name}
            className={'card metric ' + name}
            title={'Previous ' + days + ' days: ' + old}
            onClick={() =>
              go('verifications', 'days=' + days + (name === 'total' ? '' : '&status=' + name))
            }
          >
            <span className="metric-label">
              <span className="tile">
                <Icon />
              </span>
              {title}
            </span>
            <span className="metric-value">
              <b>{n.toLocaleString()}</b>
              {old > 0 && (
                <span className={'trend ' + (better ? 'positive' : 'negative')}>
                  <Up />
                  {Math.abs(change)}%
                </span>
              )}
            </span>
            <Spark name={'trend-' + name} values={values} />
          </button>
        )
      })}
    </div>
  )
}

function Activity({ entries }: { entries: [string, Counts][] }) {
  const [hover, setHover] = useState<number | null>(null)
  const [hidden, hide] = useState('')
  const series = [
    { label: 'Total', values: entries.map(([, row]) => total(row)), color: '#7451ef' },
    { label: 'Verified', values: entries.map(([, row]) => row.verified), color: '#13b88d' },
  ]
  const high = Math.max(...series[0].values)
  const step =
    [1, 2, 5, 10, 20, 25, 50, 100, 200, 500, 1000].find((i) => i * 4 >= high) ?? Math.ceil(high / 4)
  const end = entries.length - 1
  const x = (i: number) => (100 * i) / end + '%'
  const active = hover !== null && hover <= end ? hover : null
  return (
    <section className="card activity">
      <div className="card-heading">
        <h2>Verification activity</h2>
        <div className="legend">
          {series.map((s) => (
            <button
              key={s.label}
              aria-pressed={hidden !== s.label}
              onClick={() => hide(hidden === s.label ? '' : s.label)}
            >
              <i style={{ background: s.color }} />
              {s.label}
            </button>
          ))}
        </div>
      </div>
      <div
        className="plot"
        onPointerMove={(e) => {
          const bounds = e.currentTarget.getBoundingClientRect()
          setHover(
            Math.max(0, Math.min(end, Math.round((end * (e.clientX - bounds.left)) / bounds.width))),
          )
        }}
        onPointerLeave={() => setHover(null)}
        onBlur={() => setHover(null)}
      >
        {[0, 1, 2, 3, 4].map((i) => (
          <div key={i} className="gridline" style={{ bottom: i * 25 + '%' }}>
            <span>{i * step}</span>
          </div>
        ))}
        <svg viewBox="0 0 600 200" preserveAspectRatio="none" aria-hidden="true">
          {series
            .filter((s) => s.label !== hidden)
            .map(({ label, values, color }) => {
              const d = path(values, 4 * step, 600, 200)
              return (
                <g key={label}>
                  <defs>
                    <linearGradient id={label} x2="0" y2="1">
                      <stop stopColor={color} stopOpacity={label === 'Total' ? 0.22 : 0.12} />
                      <stop offset="1" stopColor={color} stopOpacity=".005" />
                    </linearGradient>
                  </defs>
                  <path d={d + ' V200 H0 Z'} fill={'url(#' + label + ')'} />
                  <path
                    d={d}
                    fill="none"
                    stroke={color}
                    strokeWidth="2.6"
                    vectorEffect="non-scaling-stroke"
                    strokeLinecap="round"
                  />
                </g>
              )
            })}
        </svg>
        {entries.map(([date, row], i) => (
          <button
            key={date}
            className="datapoint"
            style={{ left: x(i), width: 80 / end + '%' }}
            aria-label={dateLabel(date) + ', ' + total(row) + ' total, ' + row.verified + ' verified'}
            onFocus={() => setHover(i)}
          >
            {i % Math.ceil(entries.length / 7) === 0 && (
              <span className={(i / Math.ceil(entries.length / 7)) % 2 ? 'alternate' : ''}>
                {dateLabel(date, false)}
              </span>
            )}
          </button>
        ))}
        {active !== null && (
          <div className="cross" style={{ left: x(active) }}>
            {series
              .filter((s) => hidden !== s.label)
              .map((s) => (
                <i
                  key={s.label}
                  style={{ bottom: (100 * s.values[active]) / (4 * step) + '%', background: s.color }}
                />
              ))}
            <div className={'tooltip ' + (active > end / 2 ? 'flip' : '')}>
              <b>{dateLabel(entries[active][0])}</b>
              {series.map((s) => (
                <span key={s.label}>
                  {s.label} <strong>{s.values[active]}</strong>
                </span>
              ))}
            </div>
          </div>
        )}
      </div>
    </section>
  )
}

function Breakdown({ rows }: { rows: Counts[] }) {
  const { go, days } = useApp()
  const [focus, set] = useState<Status | null>(null)
  const all = sum(rows.map(total))
  let offset = 0
  const stats = statuses.map((status) => {
    const count = sum(rows.map((r) => r[status]))
    const length = all ? (100 * count) / all : 0
    const start = offset
    offset += length
    return { status, count, length, start }
  })
  const choose = (s: Status) => go('verifications', 'status=' + s + '&days=' + days)
  const selected = stats.find((s) => s.status === (focus || 'verified'))!
  return (
    <section className="card breakdown">
      <div className="card-heading">
        <h2>Status breakdown</h2>
        <span
          className="hint"
          tabIndex={0}
          aria-label="Each response counts once by its most severe verdict."
        >
          <Info />
        </span>
      </div>
      <div className="distribution">
        <div className="ring" onMouseLeave={() => set(null)}>
          <svg viewBox="0 0 120 120" aria-hidden="true">
            {!all && <circle cx="60" cy="60" r="51" stroke="var(--line)" fill="none" strokeWidth="13" />}
            {stats
              .filter((s) => s.length > 0)
              .map(({ status, length, start }) => {
                const gap = length === 100 ? 0 : Math.min(0.82, length / 3)
                return (
                  <circle
                    key={status}
                    cx="60"
                    cy="60"
                    r="51"
                    pathLength={100}
                    strokeWidth={focus === status ? 15 : 13}
                    stroke={'var(--' + status + ')'}
                    fill="none"
                    strokeDasharray={length - gap + ' 100'}
                    strokeDashoffset={-start - gap / 2}
                    onMouseEnter={() => set(status)}
                    onClick={() => choose(status)}
                  />
                )
              })}
          </svg>
          <div>
            <strong>{all ? percent(selected.count, all) + '%' : '—'}</strong>
            {labels[selected.status]}
          </div>
        </div>
        <div className="distribution-key">
          {stats.map(({ status, count }) => (
            <button
              key={status}
              onMouseEnter={() => set(status)}
              onMouseLeave={() => set(null)}
              onFocus={() => set(status)}
              onBlur={() => set(null)}
              onClick={() => choose(status)}
            >
              <i style={{ background: 'var(--' + status + ')' }} />
              {labels[status]}
              <b>{count.toLocaleString()}</b>
            </button>
          ))}
        </div>
      </div>
    </section>
  )
}

export function Dashboard() {
  const { base, summary, days, setDays, go, version, space, open } = useApp()
  const checks = useData<History>(base + '/checks?limit=6&days=' + days, version)
  if (space === 'workspace' && !summary.documents.length)
    return (
      <>
        <Heading title="Overview" />
        <section className="card padded stack">
          <h2>Start with a document</h2>
          <p>TruthSync needs a policy or reference document before it can verify an answer.</p>
          {['admin', 'guest'].includes(summary.role) ? (
            <div>
              <button className="btn primary" onClick={() => open({ kind: 'upload' })}>
                Add document <ArrowRight />
              </button>
            </div>
          ) : (
            <p>Ask an administrator to publish a document.</p>
          )}
        </section>
      </>
    )
  const entries = Object.entries(summary.series)
  const half = entries.length / 2
  const current = entries.slice(half).map(([, r]) => r)
  return (
    <>
      <Heading title="Overview">
        <label className="btn select">
          <CalendarDays />
          Last {days} days
          <ChevronDown />
          <select aria-label="Date range" value={days} onChange={(e) => setDays(+e.target.value)}>
            {[7, 14, 30].map((n) => (
              <option key={n} value={n}>
                Last {n} days
              </option>
            ))}
          </select>
        </label>
        <VerifyButton />
      </Heading>
      {space === 'demo' ? <OwnDocuments /> : <UpdateBanner />}
      <Metrics current={current} previous={entries.slice(0, half).map(([, r]) => r)} />
      <div className="charts">
        <Activity entries={entries.slice(half)} />
        <Breakdown rows={current} />
      </div>
      <section className="card recent">
        <div className="card-heading">
          <h2>Recent verifications</h2>
          <button className="link" onClick={() => go('verifications')}>
            View all <ArrowRight />
          </button>
        </div>
        {checks.data ? <CheckTable rows={checks.data.rows} /> : <Loading error={checks.error} />}
      </section>
    </>
  )
}
