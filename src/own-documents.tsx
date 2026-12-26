import { ArrowRight, FileText } from 'lucide-react'
import { useApp } from './api'

const repo = 'https://github.com/AyushKumar-FSD/TruthSync'
export const guideUrl = repo + '/blob/main/docs/TruthSync-Guide.pdf'

export function OwnDocuments() {
  const { summary, space, selectSpace } = useApp()
  const visitor = summary.role === 'visitor'
  return (
    <section className="own-documents">
      <div>
        <h2>Check answers against your own documents</h2>
        <p>
          {visitor
            ? 'Run the app locally and switch to '
            : space === 'workspace'
              ? 'You’re in '
              : 'Switch to '}
          <strong>My workspace</strong>. Add a PDF, TXT or Markdown file in{' '}
          <strong>Knowledge base</strong>.
        </p>
      </div>
      <div className="actions">
        <a className="link" href={guideUrl} target="_blank" rel="noreferrer">
          <FileText /> Guide (PDF)
        </a>
        {visitor ? (
          <a className="btn" href={repo + '#run-locally'} target="_blank" rel="noreferrer">
            Local setup <ArrowRight />
          </a>
        ) : (
          <button className="btn" onClick={() => selectSpace('workspace', 'knowledge')}>
            My workspace <ArrowRight />
          </button>
        )}
      </div>
    </section>
  )
}
