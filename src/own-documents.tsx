import { ArrowRight, FileText } from 'lucide-react'
import { useEffect, useRef } from 'react'
import { forgetSession, guestDeadline, request, startSession, useAction, useApp } from './api'
import { ErrorText, Modal } from './shared'

const repo = 'https://github.com/AyushKumar-FSD/TruthSync'
export const guideUrl = repo + '/blob/main/docs/TruthSync-Guide.pdf'

export function OwnDocuments() {
  const { summary, selectSpace } = useApp()
  const visitor = summary.role === 'visitor'
  return (
    <section className="own-documents">
      <div>
        <h2>Check answers against your own documents</h2>
        <p>
          {visitor
            ? 'Try a private 30-minute workspace with your own PDF, TXT or Markdown file.'
            : 'Add a PDF, TXT or Markdown file in My workspace to verify your own answers.'}
        </p>
      </div>
      <div className="actions">
        <a className="link" href={guideUrl} target="_blank" rel="noreferrer">
          <FileText /> Guide (PDF)
        </a>
        <button className="btn" onClick={() => selectSpace('workspace', 'knowledge')}>
          My workspace <ArrowRight />
        </button>
      </div>
    </section>
  )
}

export function SessionDialog({ ending }: { ending: boolean }) {
  const { selectSpace, open } = useApp()
  const { busy, run, error } = useAction()
  const controller = useRef(new AbortController())
  useEffect(() => () => controller.current.abort(), [])
  function submit() {
    run(async () => {
      if (ending) {
        await request('/api/temporary/end', {})
        forgetSession()
      } else {
        await startSession(controller.current.signal)
        selectSpace('workspace', 'knowledge')
      }
    })
  }
  return (
    <Modal title={ending ? 'Delete this workspace?' : 'Start a private workspace'}>
      <div className="stack">
        {ending ? (
          <p>
            All your documents, checks and reviews will be deleted. Export a CSV from Verifications
            first if you need a copy.
          </p>
        ) : (
          <>
            <p>
              Add your own documents and verify answers here. No installation or sign-in required.
            </p>
            <div className="notice">
              This tab has access for up to 30 minutes. The free server can reset sooner after
              inactivity or a restart.
            </div>
            <p>
              Published text and answers are processed on our server. Use non-sensitive examples
              only. You can delete your session at any time.
            </p>
            <small>
              Up to 6 document versions and 25 saved answers. Starting the server can take about a
              minute.
            </small>
          </>
        )}
        <ErrorText error={error} />
        <button className="btn primary" disabled={busy} onClick={submit}>
          {ending
            ? busy
              ? 'Deleting…'
              : 'Delete workspace'
            : busy
              ? 'Starting workspace…'
              : 'Start workspace'}
        </button>
        <button className="link" onClick={() => open(null)}>
          Cancel
        </button>
      </div>
    </Modal>
  )
}

export function SessionBar() {
  const { open } = useApp()
  const time = new Date(guestDeadline()).toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
  })
  return (
    <div className="session-bar">
      <span>Private session · Ends by {time}</span>
      <button className="link" onClick={() => open({ kind: 'end' })}>
        End session
      </button>
    </div>
  )
}
