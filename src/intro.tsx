import { useState } from 'react'
import {
  ArrowRight,
  BookOpenCheck,
  CirclePlay,
  FileClock,
  MessageSquareText,
  ScanLine,
  ShieldCheck,
} from 'lucide-react'
import { dateLabel, useApp, useData, type Result } from './api'
import { Badge, Loading } from './shared'

export function Intro() {
  const { go, open } = useApp()
  const [current, change] = useState(true)
  const { data, error } = useData<{ before: Result; after: Result }>('/api/scenario')
  const claim = (current ? data?.after : data?.before)?.claims[0]
  const cite = claim?.citations[0]
  return (
    <div className="intro">
      <header className="row">
        <div className="brand">
          <img src="/logo.svg" alt="" />
          TruthSync
        </div>
        <div className="actions">
          <button onClick={() => go('benchmarks')}>Benchmarks</button>
          <button onClick={() => go('api')}>API</button>
          <button className="btn" onClick={() => go('overview')}>
            Open dashboard <ArrowRight />
          </button>
        </div>
      </header>
      <main>
        <section className="hero">
          <div>
            <div className="eyebrow">
              <ShieldCheck />
              AI response verification
            </div>
            <h1>
              Policies change.
              <br />
              <em>
                Do your AI
                <br className="break" /> answers?
              </em>
            </h1>
            <p>
              Check AI answers against the policy that applied at the time. When a document changes,
              TruthSync finds stale answers and shows the evidence to correct them.
            </p>
            <div className="actions">
              <button className="btn primary" onClick={() => go('time')}>
                Try the time machine <ArrowRight />
              </button>
              <button className="btn" onClick={() => open({ kind: 'demo' })}>
                <CirclePlay />
                60-second tour
              </button>
            </div>
          </div>
          <div className="stage">
            <section className="proof card stack">
              <div className="row">
                <h2>One answer, two dates</h2>
                <FileClock />
              </div>
              <div className="tabs">
                {['January 2026', 'December 2026'].map((t, i) => (
                  <button
                    key={t}
                    aria-pressed={current === !!i}
                    className={current === !!i ? 'active' : ''}
                    onClick={() => change(!!i)}
                  >
                    {t}
                  </button>
                ))}
              </div>
              {claim && cite ? (
                <div className="stack" aria-live="polite">
                  <div className="quote">
                    <small>
                      <MessageSquareText />
                      AI assistant
                    </small>
                    <p>
                      You can request a refund within <mark className={claim.status}>30 days</mark>.
                    </p>
                  </div>
                  <div className="row">
                    <Badge status={claim.status} />
                    <small>As of {dateLabel(claim.day)}</small>
                  </div>
                  <div className="correction">
                    <span>
                      <BookOpenCheck />
                      {cite.title} v{cite.version}
                    </span>
                    {cite.quote}
                  </div>
                  <button className="link" onClick={() => go('impact')}>
                    Compare policy versions <ArrowRight />
                  </button>
                </div>
              ) : (
                <Loading error={error} />
              )}
            </section>
          </div>
        </section>
        <section className="steps-row">
          <button onClick={() => go('knowledge')}>
            <BookOpenCheck />
            <strong>Version your sources</strong>
            <span>Set effective dates and resolve conflicts across documents.</span>
          </button>
          <button onClick={() => go('lab')}>
            <ScanLine />
            <strong>Check each claim</strong>
            <span>Try a sample chatbot and see which statements need evidence.</span>
          </button>
          <button onClick={() => go('impact')}>
            <FileClock />
            <strong>Track policy changes</strong>
            <span>Find affected answers and review corrections with citations.</span>
          </button>
        </section>
      </main>
    </div>
  )
}
