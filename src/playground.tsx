import { useState } from 'react'
import { Bot, ArrowRight, ShieldCheck, RotateCcw } from 'lucide-react'
import { request, useAction, useApp, type Check, type Result } from './api'
import { Findings } from './checks'
import { Heading, ErrorText } from './shared'

const prompts = [
  ['Retail', 'How long do I have to request a refund?'],
  ['Logistics', 'How long does standard shipping take?'],
  ['HR', 'What is the annual leave allowance?'],
  ['Software', 'How long is the free trial?'],
  ['Gift cards', 'Do gift cards expire?'],
  ['International', 'Do you ship internationally?'],
]
export function Playground() {
  const { base, space, open, refresh, summary } = useApp()
  const [question, ask] = useState(prompts[0][1])
  const [external, provider] = useState(false)
  const [correct, mode] = useState(false)
  const [answer, write] = useState('')
  const [result, show] = useState<Result>()
  const { busy, error, run } = useAction()
  function reset() {
    write('')
    show(undefined)
  }
  function preview(text: string) {
    run(async () => {
      const r = await request<Result>(base + '/preview', { text })
      write(text)
      show(r)
    })
  }
  return (
    <>
      <Heading title="AI playground">
        <button
          className="btn"
          onClick={() => {
            reset()
            ask(prompts[0][1])
            mode(false)
            provider(false)
          }}
        >
          <RotateCcw />
          Reset
        </button>
      </Heading>
      <div className="pair lab">
        <section className="card padded stack">
          <div className="row">
            <h2 className="inline">
              <Bot />
              Assistant
            </h2>
            <select
              aria-label="Assistant"
              disabled={busy}
              value={external ? 'external' : 'sample'}
              onChange={(e) => {
                provider(e.target.value === 'external')
                reset()
              }}
            >
              <option value="sample">Sample chatbot</option>
              {summary.external && <option value="external">External model</option>}
            </select>
          </div>
          <p className="muted">
            {external
              ? 'Only your question is sent to the configured model.'
              : 'The local assistant selects a sample answer by meaning. Some answers deliberately use older policies.'}
          </p>
          <div className="examples">
            {prompts.map(([t, q]) => (
              <button
                key={t}
                disabled={busy}
                onClick={() => {
                  ask(q)
                  reset()
                }}
              >
                {t}
              </button>
            ))}
          </div>
          <label>
            Question
            <textarea
              value={question}
              disabled={busy}
              rows={3}
              onChange={(e) => {
                ask(e.target.value)
                reset()
              }}
              maxLength={8000}
            />
          </label>
          <button
            className="btn primary"
            disabled={busy || !question.trim()}
            onClick={() =>
              run(async () => {
                const r = await request<{ text: string; result: Result }>(base + '/chat', {
                  question,
                  external,
                })
                write(r.text)
                show(r.result)
              })
            }
          >
            {busy ? 'Checking…' : 'Ask & verify'} <ArrowRight />
          </button>
          <label>
            Assistant answer
            <textarea
              value={answer}
              disabled={busy}
              rows={4}
              maxLength={8000}
              placeholder="Or paste a response to check…"
              onChange={(e) => {
                write(e.target.value)
                show(undefined)
              }}
            />
          </label>
          <div className="actions">
            <button className="btn" disabled={!answer.trim() || busy} onClick={() => preview(answer)}>
              Check answer
            </button>
            {result && summary.role !== 'visitor' && (
              <button
                className="btn"
                disabled={busy}
                onClick={() =>
                  run(async () => {
                    const r = await request<Check>(base + '/verify', { text: answer })
                    refresh()
                    open({ kind: 'check', id: r.id })
                  })
                }
              >
                Save verification
              </button>
            )}
          </div>
          <ErrorText error={error} />
        </section>
        <section className="card padded stack">
          <h2 className="inline">
            <ShieldCheck />
            TruthSync
          </h2>
          <div className="tabs">
            {['Monitor', 'Suggest corrections'].map((s, i) => (
              <button
                key={s}
                aria-pressed={correct === !!i}
                className={correct === !!i ? 'active' : ''}
                onClick={() => mode(!!i)}
              >
                {s}
              </button>
            ))}
          </div>
          {space === 'workspace' && (
            <small>Uses your own sources. Switch to Demo workspace for the sample policies.</small>
          )}
          {result ? (
            <>
              {correct && result.claims.some((c) => c.correction) && (
                <button
                  disabled={busy}
                  className="btn primary"
                  onClick={() => preview(result.claims.map((c) => c.correction || c.text).join(' '))}
                >
                  Apply suggestions &amp; recheck
                </button>
              )}
              <Findings result={result} corrections={correct} />
            </>
          ) : (
            <div className="empty">Ask a question to see verdicts and source citations here.</div>
          )}
        </section>
      </div>
    </>
  )
}
