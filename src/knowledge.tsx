import { OwnDocuments } from './own-documents'
import { useState, type FormEvent } from 'react'
import {
  ChevronRight,
  FilePlus2,
  FileText,
  RefreshCw,
  Search,
  TriangleAlert,
  Upload,
} from 'lucide-react'
import { dateLabel, request, stateOf, useAction, useApp, useData, type Doc } from './api'
import { ErrorText, Evidence, Heading, Loading, Modal } from './shared'

export function Knowledge() {
  const {
    summary: { documents, today, conflicts, role },
    query,
    open,
    go,
  } = useApp()
  const [q, set] = useState('')
  const [all, setAll] = useState(false)
  const visible = documents.filter(
    (d) =>
      d.title.toLowerCase().includes(q.toLowerCase()) &&
      (all || ['Scheduled', 'Active'].includes(stateOf(d, today))),
  )
  return (
    <>
      <Heading title="Knowledge base">
        {['admin', 'guest'].includes(role) && (
          <button className="btn primary" onClick={() => open({ kind: 'upload' })}>
            <Upload />
            Add document
          </button>
        )}
      </Heading>
      {role === 'visitor' ? (
        <OwnDocuments />
      ) : (
        <div className="notice row">
          <span className="inline">
            <RefreshCw /> Changes automatically recheck saved responses.
          </span>
          <button className="link" onClick={() => go('verifications', 'changed=true')}>
            Changed results <ChevronRight />
          </button>
        </div>
      )}
      <div className="tabs">
        <button className={query !== 'conflicts' ? 'active' : ''} onClick={() => go('knowledge')}>
          Documents
        </button>
        <button
          className={query === 'conflicts' ? 'active' : ''}
          onClick={() => go('knowledge', 'conflicts')}
        >
          Conflicts · {conflicts.length}
        </button>
      </div>
      {query === 'conflicts' && !conflicts.length && (
        <div className="card padded">No conflicting statements found for today.</div>
      )}
      {query === 'conflicts' && conflicts.length > 0 && (
        <details open className="card conflict">
          <summary>
            <TriangleAlert />
            {conflicts.length} source conflict{conflicts.length === 1 ? '' : 's'} detected
            <ChevronRight />
          </summary>
          <div className="stack">
            <p>
              Official sources take priority over standard and reference documents. Conflicting evidence
              of equal authority requires review.
            </p>
            {conflicts.map((pair, i) => (
              <div className="pair" key={i}>
                {pair.map((s) => (
                  <Evidence source={s} key={s.id} />
                ))}
              </div>
            ))}
          </div>
        </details>
      )}
      {query !== 'conflicts' && (
        <section className="card">
          <div className="controls">
            <label className="search">
              <Search />
              <input
                type="search"
                placeholder="Search documents…"
                aria-label="Search documents"
                value={q}
                onChange={(e) => set(e.target.value)}
              />
            </label>
            <label className="inline">
              <input type="checkbox" checked={all} onChange={(e) => setAll(e.target.checked)} />
              Include past versions
            </label>
            <small>{documents.length} versions processed</small>
          </div>
          <div className="scroll">
            <table className="documents">
              <thead>
                <tr>
                  <th>Document</th>
                  <th>Version</th>
                  <th>Authority</th>
                  <th>Effective date</th>
                  <th>Status</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {visible.map((d) => (
                  <tr key={d.id} onClick={() => open({ kind: 'document', id: d.id })}>
                    <td>
                      <button className="inline">
                        <FileText />
                        {d.title}
                      </button>
                    </td>
                    <td>v{d.version}</td>
                    <td>{d.authority}</td>
                    <td>{dateLabel(d.effective)}</td>
                    <td>
                      <span className={'tag ' + stateOf(d, today)}>{stateOf(d, today)}</span>
                    </td>
                    <td>
                      <ChevronRight />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {!visible.length && (
            <div className="empty">
              {role === 'guest' && !documents.length
                ? 'Start with Add document. Upload a policy or paste a rule, then verify an answer.'
                : 'No documents in this view. Add a policy or include historical versions.'}
            </div>
          )}
        </section>
      )}
    </>
  )
}

export function DocumentDetail({ id }: { id: number }) {
  const {
    base,
    go,
    summary: { documents, today, role },
    open,
  } = useApp()
  const { data: d, error } = useData<Doc & { body: string }>(base + '/documents/' + id)
  const versions = documents.filter((v) => v.title === d?.title)
  return (
    <Modal title={d ? d.title : 'Document'}>
      {d ? (
        <div className="stack">
          <div className="row">
            <span className={'tag ' + stateOf(d, today)}>
              {stateOf(d, today)} · v{d.version}
            </span>
            {d.authority} authority
          </div>
          <p>
            Effective {dateLabel(d.effective)}
            {d.until ? ' until ' + dateLabel(d.until) + ' (exclusive)' : ''}
          </p>
          <div className="doc-body">{d.body}</div>
          <button className="link" onClick={() => go('impact', 'id=' + id)}>
            Compare versions &amp; impact <ChevronRight />
          </button>
          <h3>Version history</h3>
          {versions.map((v) => (
            <button
              className={'version ' + (v.id === id ? 'selected' : '')}
              key={v.id}
              onClick={() => open({ kind: 'document', id: v.id })}
            >
              <b>v{v.version}</b>
              {dateLabel(v.effective)}
              <span>{stateOf(v, today)}</span>
              <ChevronRight />
            </button>
          ))}
          {['admin', 'guest'].includes(role) && (
            <button
              className="btn primary"
              onClick={() => open({ kind: 'upload', doc: versions[0] })}
            >
              <FilePlus2 />
              Add new version
            </button>
          )}
        </div>
      ) : (
        <Loading error={error} />
      )}
    </Modal>
  )
}

export function UploadDoc({ doc }: { doc?: Doc }) {
  const { summary, base, open, refresh, go } = useApp()
  const guest = summary.role === 'guest'
  const [title, name] = useState(doc?.title || '')
  const [body, set] = useState('')
  const [authority, rank] = useState(doc?.authority || 'Official')
  const [effective, start] = useState(summary.today)
  const [expires, end] = useState('')
  const { error, busy, run } = useAction()
  const previous = summary.documents.find((d) => d.title.toLowerCase() === title.trim().toLowerCase())
  function read(file?: File) {
    if (!file) return
    run(async () => {
      if (!/\.(pdf|txt|md|markdown)$/i.test(file.name))
        throw Error('Choose a PDF, TXT or Markdown file.')
      if (file.size > 5 * 1024 * 1024) throw Error('Select a file smaller than 5 MB.')
      const text = file.name.toLowerCase().endsWith('.pdf')
        ? guest
          ? await (await import('./pdf')).readPdf(file)
          : (await request<{ body: string }>('/api/extract', file)).body
        : await file.text()
      if (text.includes('\0') || text.includes('\uFFFD')) throw Error('Use UTF-8 text or a PDF.')
      if (!text.trim()) throw Error('This document is empty.')
      if (text.length > (guest ? 8000 : 100000))
        throw Error(
          guest
            ? 'Split the document into sections of up to 8,000 characters.'
            : 'Split this document into smaller sections.',
        )
      set(text)
      if (!title) name(file.name.replace(/\.[^.]+$/, ''))
    })
  }
  function submit(e: FormEvent) {
    e.preventDefault()
    run(async () => {
      const { changed, queued, id } = await request<{
        changed: number
        queued: boolean
        id: number
      }>(base + '/documents', {
        title,
        body,
        authority,
        effective,
        expires: expires || null,
      })
      refresh(
        queued
          ? 'Document saved · Rechecking in background'
          : 'Document saved · ' + changed + ' saved results changed',
      )
      open(null)
      go('impact', 'id=' + id)
    })
  }
  return (
    <Modal title={doc ? 'Add new version' : 'Add document'}>
      <form className="stack" onSubmit={submit}>
        <label className="file">
          <Upload />{' '}
          {guest
            ? 'Text PDF (10 pages), TXT or Markdown · 5 MB'
            : 'PDF, TXT or Markdown · 5 MB · OCR for up to 10 scanned pages'}
          <input
            type="file"
            accept=".pdf,.txt,.md,.markdown"
            onChange={(e) => read(e.target.files?.[0])}
          />
        </label>
        <label>
          Document title
          <input
            required
            maxLength={120}
            value={title}
            readOnly={!!doc}
            onChange={(e) => name(e.target.value)}
            placeholder="e.g. Refund Policy"
          />
        </label>
        {previous && (
          <small>
            Publishing v{previous.version + 1} replaces v{previous.version} from the effective date.
            Choose a date after {dateLabel(previous.effective)}.
          </small>
        )}
        <div className="pair">
          <label>
            Effective from
            <input required type="date" value={effective} onChange={(e) => start(e.target.value)} />
          </label>
          <label>
            Expires on (optional)
            <input type="date" value={expires} onChange={(e) => end(e.target.value)} />
          </label>
        </div>
        <label>
          Authority
          <select value={authority} onChange={(e) => rank(e.target.value)}>
            {['Official', 'Standard', 'Reference'].map((a) => (
              <option key={a}>{a}</option>
            ))}
          </select>
        </label>
        <label>
          Document text
          <textarea
            rows={5}
            maxLength={100000}
            required
            placeholder="Paste policy text here or review the extracted content…"
            value={body}
            onChange={(e) => set(e.target.value)}
          />
        </label>
        <small>
          {guest
            ? 'Review before publishing to the server. Up to 8,000 characters and 40 statements per document. Use non-sensitive text.'
            : 'Check the text and numbers before publishing. Saved versions are permanent.'}
        </small>
        <ErrorText error={error} />
        <button disabled={busy} className="btn primary">
          {busy ? 'Processing…' : previous ? 'Publish version' : 'Publish document'}
        </button>
      </form>
    </Modal>
  )
}
