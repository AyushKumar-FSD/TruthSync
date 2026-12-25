import { useEffect, useRef, type ReactNode } from 'react'
import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  CircleHelp,
  CircleX,
  Clock3,
  Download,
  FileText,
  LoaderCircle,
  X,
} from 'lucide-react'
import {
  dateLabel,
  download,
  labels,
  request,
  useAction,
  useApp,
  type Status,
  type Citation,
} from './api'

export function Modal({
  title,
  children,
  wide = false,
}: {
  title: string
  children: ReactNode
  wide?: boolean
}) {
  const { open } = useApp()
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const el = ref.current!
    el.showModal()
    return () => el.close()
  }, [])
  return (
    <dialog
      ref={ref}
      className={wide ? 'wide' : ''}
      aria-label={title}
      onCancel={() => open(null)}
      onClick={(e) => {
        if (e.target === ref.current) open(null)
      }}
    >
      <div className="dialog-inner">
        <header>
          <h2>{title}</h2>
          <button className="icon" aria-label="Close" onClick={() => open(null)}>
            <X />
          </button>
        </header>
        <div className="modal-body">{children}</div>
      </div>
    </dialog>
  )
}
export function Badge({ status }: { status: Status }) {
  const Icon = {
    verified: CheckCircle2,
    outdated: Clock3,
    contradiction: CircleX,
    unsupported: CircleHelp,
  }[status]
  return (
    <span className={'badge ' + status}>
      <Icon />
      {labels[status]}
    </span>
  )
}
export function Evidence({ source: s }: { source: Citation }) {
  const { open, summary } = useApp()
  const available = summary.documents.some(
    (d) =>
      d.id === s.id && d.title === s.title && d.effective === s.effective && d.version === s.version,
  )
  return (
    <button
      className="evidence"
      disabled={!available}
      onClick={() => open({ kind: 'document', id: s.id })}
    >
      <span>
        <FileText />
        {s.title} v{s.version} · §{s.sentence}
      </span>
      <small>
        {s.historical ? 'Historical · ' : ''}
        {s.authority} · Effective {dateLabel(s.effective)}
      </small>
      <q>{s.quote}</q>
    </button>
  )
}
export function Loading({ error }: { error?: string }) {
  return error ? (
    <p role="alert" className="error">
      {error}
    </p>
  ) : (
    <div className="loading" role="status">
      <LoaderCircle className="spin" /> Loading…
    </div>
  )
}
export function ErrorText({ error }: { error: string }) {
  return error ? (
    <p role="alert" className="error">
      {error}
    </p>
  ) : null
}
export function Pager({ page, more, set }: { page: number; more: boolean; set: (p: number) => void }) {
  if (!page && !more) return null
  return (
    <footer className="pager">
      <button disabled={!page} onClick={() => set(page - 1)}>
        <ArrowLeft /> Previous
      </button>
      Page {page + 1}
      <button disabled={!more} onClick={() => set(page + 1)}>
        Next <ArrowRight />
      </button>
    </footer>
  )
}
export function Export({ query }: { query: string }) {
  const { base } = useApp()
  const { run, busy, error } = useAction()
  return (
    <>
      <button
        className="btn"
        disabled={busy}
        onClick={() =>
          run(async () => {
            download(
              await request<Blob>(base + '/checks?export=true&' + query, undefined, undefined, true),
              'truthsync-report.csv',
            )
          })
        }
      >
        <Download />
        Export CSV
      </button>
      <ErrorText error={error} />
    </>
  )
}
export function Heading({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="heading">
      <h1>{title}</h1>
      <div className="actions">{children}</div>
    </div>
  )
}
export function VerifyButton() {
  const { open } = useApp()
  return (
    <button className="btn primary" onClick={() => open({ kind: 'verify' })}>
      <span className="plus">+</span> Verify response
    </button>
  )
}
