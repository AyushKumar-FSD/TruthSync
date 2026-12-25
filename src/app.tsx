import { useEffect, useState, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import {
  ArrowRight,
  History as Timeline,
  GitCompare,
  Bot,
  Home,
  Bell,
  BookOpen,
  Boxes,
  Building2,
  ChartNoAxesCombined,
  Check,
  ChevronDown,
  ChevronRight,
  CircleHelp,
  ClipboardCheck,
  CodeXml,
  FileClock,
  FileText,
  LayoutDashboard,
  ListChecks,
  Menu,
  PanelLeft,
  Search,
  ShieldCheck,
  Sparkles,
  X,
} from 'lucide-react'
import '@fontsource-variable/inter'
import './styles.css'
import './upgrade.css'
import { Intro } from './intro'
import { TimeMachine, Impact } from './temporal'
import { Playground } from './playground'
import {
  ago,
  showcase,
  connected,
  pages,
  spaces,
  unlock,
  useApp,
  useData,
  Workspace,
  type History,
  type Page,
  type Panel,
  type Space,
  type Summary,
  type Events,
} from './api'
import { Dashboard } from './dashboard'
import { Audit, CheckTable, Detail, Findings, HistoryPage, Verify } from './checks'
import { Knowledge, DocumentDetail, UploadDoc } from './knowledge'
import { API, Benchmarks, Demo, Help } from './tools'
import { Loading, Modal } from './shared'

const icons = {
  home: Home,
  time: Timeline,
  impact: GitCompare,
  lab: Bot,
  overview: LayoutDashboard,
  verifications: ListChecks,
  knowledge: BookOpen,
  review: ClipboardCheck,
  audit: FileClock,
  benchmarks: ChartNoAxesCombined,
  api: CodeXml,
}

function Side({ page }: { page: Page }) {
  const { summary, open, go } = useApp()
  return (
    <aside>
      <button className="brand" onClick={() => go('home')}>
        <img src="/logo.svg" alt="" />
        TruthSync
      </button>
      <nav>
        {(Object.keys(pages) as Page[])
          .filter((p) => p !== 'home')
          .map((p) => {
            const Icon = icons[p]
            return (
              <div key={p}>
                {p === 'overview' && <div className="nav-label">Workspace</div>}
                {p === 'knowledge' && <div className="nav-label">Knowledge</div>}
                {p === 'review' && <div className="nav-label">Monitoring</div>}
                {p === 'benchmarks' && <div className="nav-label">Developer</div>}
                <button
                  className={page === p ? 'current' : ''}
                  aria-current={page === p ? 'page' : undefined}
                  onClick={() => go(p)}
                >
                  <Icon />
                  {pages[p]}
                  {p === 'review' && summary.pending > 0 && <span>{summary.pending}</span>}
                </button>
              </div>
            )
          })}
      </nav>
      <div className="side-end">
        <button className="demo-card" onClick={() => open({ kind: 'demo' })}>
          <svg className="art" viewBox="0 0 184 88" fill="none" aria-hidden="true">
            <defs>
              <pattern id="dots" x="0" y="0" width="10" height="10" patternUnits="userSpaceOnUse">
                <circle cx="1" cy="1" r=".8" fill="#b5a3fd" />
              </pattern>
              <linearGradient id="layer" x2=".35" y2="1">
                <stop stopColor="#b8aaff" />
                <stop offset="1" stopColor="#6241e6" />
              </linearGradient>
            </defs>
            <rect width="184" height="82" fill="url(#dots)" opacity=".6" />
            {[20, 10, 0].map((y, i) => (
              <g key={i} transform={'translate(0 ' + y + ')'} opacity={0.45 + i * 0.27}>
                <path
                  d="M51 32 Q50 29 56 27 L87 12 Q92 10 97 12 L129 27 Q135 31 131 34 L97 52 Q92 54 87 52 L53 35Z"
                  fill="url(#layer)"
                  stroke="#fff"
                  strokeWidth="1.4"
                />
              </g>
            ))}
            <path
              d="m79 32 8 5 17-11"
              stroke="white"
              strokeWidth="4"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            <path
              d="m34 35 2 7 6 2-6 2-2 7-2-7-7-2 7-2zm111-24 2.5 8 7 2.5-7 2.5-2.5 8-2.5-8-7-2.5 7-2.5z"
              fill="#9376f7"
            />
          </svg>
          <strong>Interactive demo</strong>
          <span>See how policy changes trigger re-verification.</span>
          <b>
            Try demo <ArrowRight />
          </b>
        </button>
        <button className="help" onClick={() => open({ kind: 'help' })}>
          <CircleHelp />
          Help &amp; support
        </button>
      </div>
    </aside>
  )
}

function SearchBox() {
  const [q, set] = useState('')
  const { base, summary, open } = useApp()
  const { data, error } = useData<History>(base + '/checks?limit=5&q=' + encodeURIComponent(q))
  return (
    <Modal title="Search workspace">
      <div className="stack">
        <label className="search">
          <Search />
          <input
            autoFocus
            maxLength={200}
            value={q}
            placeholder="Find documents and responses…"
            onChange={(e) => set(e.target.value)}
          />
        </label>
        <h3>Documents</h3>
        {summary.documents
          .filter((d) => d.title.toLowerCase().includes(q.toLowerCase()))
          .slice(0, 4)
          .map((d) => (
            <button className="inline" key={d.id} onClick={() => open({ kind: 'document', id: d.id })}>
              <FileText />
              {d.title} v{d.version}
            </button>
          ))}
        <h3>Responses</h3>
        {data ? (
          data.rows.map((r) => (
            <button className="version" key={r.id} onClick={() => open({ kind: 'check', id: r.id })}>
              <span className="line">{r.text}</span>
              <ChevronRight />
            </button>
          ))
        ) : (
          <Loading error={error} />
        )}
        {data?.rows.length === 0 && <small>No matching responses</small>}
      </div>
    </Modal>
  )
}

function Notifications() {
  const { base, summary, go } = useApp()
  const { data, error } = useData<Events>(base + '/events')
  return (
    <Modal title="Workspace updates">
      <div className="stack">
        <button className="row" onClick={() => go('review')}>
          {summary.pending} responses awaiting review <ChevronRight />
        </button>
        <button className="row" onClick={() => go('knowledge', 'conflicts')}>
          {summary.conflicts.length} knowledge conflicts <ChevronRight />
        </button>
        <h3>Recent activity</h3>
        {data ? (
          data.rows.slice(0, 4).map((e) => (
            <div className="row" key={e.id}>
              {e.action}
              <small>{ago(e.at)}</small>
            </div>
          ))
        ) : (
          <Loading error={error} />
        )}
        <button className="link" onClick={() => go('audit')}>
          Open audit log <ArrowRight />
        </button>
      </div>
    </Modal>
  )
}

function Content({ panel: p }: { panel: Panel }): ReactNode {
  const { space, open, go, summary } = useApp()
  switch (p.kind) {
    case 'demo':
      return <Demo />
    case 'verify':
      return <Verify />
    case 'check':
      return <Detail id={p.id} />
    case 'batch':
      return (
        <Modal title={p.rows.length + ' responses processed'} wide>
          <CheckTable rows={p.rows} />
        </Modal>
      )
    case 'document':
      return <DocumentDetail id={p.id} />
    case 'upload':
      return <UploadDoc doc={p.doc} />
    case 'snapshot':
      return (
        <Modal title="Verification snapshot">
          <Findings result={p.result} />
        </Modal>
      )
    case 'help':
      return <Help />
    case 'search':
      return <SearchBox />
    case 'notifications':
      return <Notifications />
    case 'profile':
      return (
        <Modal title={summary.actor + ' · ' + summary.role}>
          <div className="stack">
            <span className="inline">
              <ShieldCheck />
              {spaces[space]} · {summary.role}
            </span>
            <p>
              {summary.role === 'visitor'
                ? 'Read-only samples. Preview results disappear when you leave this page.'
                : space === 'demo'
                  ? 'Explore sample data here. Switch to My workspace to keep your own data separate.'
                  : 'All saved content stays on this server.'}
            </p>
            <button className="link" onClick={() => go('api')}>
              API access <ArrowRight />
            </button>
            <button className="link" onClick={() => open({ kind: 'help' })}>
              Help &amp; methodology <ArrowRight />
            </button>
            {summary.actor !== 'local' && summary.role !== 'visitor' && (
              <button className="btn" onClick={() => location.reload()}>
                Sign out
              </button>
            )}
          </div>
        </Modal>
      )
  }
}

function App() {
  const [hash, route] = useState(location.hash.slice(1))
  const [dest, query = ''] = hash.split('?')
  const page = Object.hasOwn(pages, dest) ? (dest as Page) : 'home'
  const [space, switchTo] = useState<Space>(
    !showcase && localStorage.getItem('truthsync-space') === 'workspace' ? 'workspace' : 'demo',
  )
  const [menu, setMenu] = useState(false)
  const [sidebar, toggle] = useState(false)
  const [days, setDays] = useState(14)
  const [version, bump] = useState(0)
  const [toast, say] = useState('')
  const [panel, open] = useState<Panel | null>(null)
  const [locked, setLocked] = useState(false)
  const [live, setLive] = useState<boolean>()
  useEffect(() => {
    if (showcase) connected.then(setLive)
  }, [])
  const base = '/api/' + space
  const { data: summary, error } = useData<Summary>(base + '/summary?days=' + days, version)
  function go(dest: Page, q = '') {
    if (page === 'home' && ['time', 'lab', 'impact'].includes(dest)) {
      switchTo('demo')
      localStorage.setItem('truthsync-space', 'demo')
      if (dest === 'impact') q = 'id=2'
    }
    location.hash = dest + (q ? '?' + q : '')
    if (matchMedia('(max-width: 900px)').matches) toggle(false)
    open(null)
    setMenu(false)
    window.scrollTo(0, 0)
  }
  function refresh(msg?: string) {
    bump((n) => n + 1)
    if (msg) say(msg)
  }
  useEffect(() => {
    const onHash = () => {
      route(location.hash.slice(1))
      open(null)
    }
    const auth = () => setLocked(true)
    const keys = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        open({ kind: 'search' })
      }
      if (e.key === 'Escape') {
        setMenu(false)
        if (matchMedia('(max-width: 900px)').matches) toggle(false)
      }
    }
    window.addEventListener('hashchange', onHash)
    window.addEventListener('locked', auth)
    window.addEventListener('keydown', keys)
    const timer = setInterval(() => {
      if (!showcase && !document.hidden) refresh()
    }, 60000)
    return () => {
      window.removeEventListener('hashchange', onHash)
      window.removeEventListener('locked', auth)
      window.removeEventListener('keydown', keys)
      clearInterval(timer)
    }
  }, [])
  useEffect(() => {
    document.title = pages[page] + ' · TruthSync'
  }, [page])
  useEffect(() => {
    const timer = setTimeout(() => say(''), 4500)
    return () => clearTimeout(timer)
  }, [toast])
  useEffect(() => {
    if (summary?.latest?.state !== 'queued') return
    const timer = setInterval(() => bump((n) => n + 1), 2000)
    return () => clearInterval(timer)
  }, [summary?.latest?.state])
  if (locked)
    return (
      <main className="locked">
        <form
          className="card padded stack"
          onSubmit={(e) => {
            e.preventDefault()
            unlock(String(new FormData(e.currentTarget).get('key')))
            setLocked(false)
            refresh()
          }}
        >
          <h1>TruthSync</h1>
          <label>
            Workspace access key
            <input name="key" type="password" required autoFocus />
          </label>
          <button className="btn primary">Unlock workspace</button>
        </form>
      </main>
    )
  if (!summary)
    return (
      <main className="locked">
        <Loading error={error} />
        {error && (
          <button className="btn" onClick={() => refresh()}>
            Retry
          </button>
        )}
      </main>
    )
  return (
    <Workspace.Provider
      value={{ base, space, summary, version, days, setDays, go, open, query, refresh }}
    >
      {page === 'home' ? (
        <Intro />
      ) : (
        <div className={'shell ' + (sidebar ? 'toggled' : '')}>
          <Side page={page} />
          {sidebar && (
            <button className="shade" aria-label="Close navigation" onClick={() => toggle(false)} />
          )}
          <div className="workspace">
            <header className="topbar">
              <button
                aria-label="Toggle navigation"
                className="icon toggle"
                onClick={() => toggle(!sidebar)}
              >
                <PanelLeft />
                <Menu />
              </button>
              <i className="divider" />
              <div className="switcher">
                <button
                  disabled={summary.role === 'visitor'}
                  onClick={() => setMenu(!menu)}
                  aria-expanded={menu}
                >
                  <Building2 />
                  {showcase
                    ? 'Sample workspace'
                    : summary.role === 'visitor'
                      ? 'Read-only demo'
                      : spaces[space]}
                  {summary.role !== 'visitor' && <ChevronDown />}
                </button>
                {menu && (
                  <>
                    <button className="dismiss" aria-label="Close menu" onClick={() => setMenu(false)} />
                    <div className="menu card">
                      {(Object.keys(spaces) as Space[]).map((s) => (
                        <button
                          key={s}
                          onClick={() => {
                            localStorage.setItem('truthsync-space', s)
                            switchTo(s)
                            go('overview')
                          }}
                        >
                          {s === 'demo' ? <Sparkles /> : <Boxes />}
                          {spaces[s]}
                          {s === space && <Check />}
                        </button>
                      ))}
                    </div>
                  </>
                )}
              </div>
              <button
                className="quick-search"
                aria-label="Search workspace"
                onClick={() => open({ kind: 'search' })}
              >
                <Search />
                <span>Search…</span>
                <kbd>Ctrl K</kbd>
              </button>
              <button
                className="icon bell"
                aria-label="Workspace updates"
                onClick={() => open({ kind: 'notifications' })}
              >
                <Bell />
                {!!(summary.conflicts.length || summary.pending) && <i />}
              </button>
              <i className="divider" />
              <button
                className="avatar"
                aria-label="Account and settings"
                onClick={() => open({ kind: 'profile' })}
              >
                {summary.role.slice(0, 2).toUpperCase()}
              </button>
            </header>
            <main key={space + hash}>
              {showcase && (
                <div role="status" className="showcase-status">
                  <span>Sample results · Dec 24, 2026</span>
                  <span>
                    {live === undefined
                      ? 'Starting live checks for custom text…'
                      : live
                        ? 'Live checks ready for custom text'
                        : 'Live checks may take longer. Samples are available.'}
                  </span>
                </div>
              )}
              {page === 'overview' && <Dashboard />}
              {page === 'time' && <TimeMachine />}
              {page === 'lab' && <Playground />}
              {page === 'impact' && <Impact />}
              {(page === 'verifications' || page === 'review') && (
                <HistoryPage review={page === 'review'} />
              )}
              {page === 'knowledge' && <Knowledge />}
              {page === 'audit' && <Audit />}
              {page === 'benchmarks' && <Benchmarks />}
              {page === 'api' && <API />}
            </main>
          </div>
        </div>
      )}
      {panel && <Content key={panel.kind + ('id' in panel ? panel.id : '')} panel={panel} />}
      {toast && (
        <div role="status" className="toast">
          <Check />
          {toast}
          <button aria-label="Dismiss" onClick={() => say('')}>
            <X />
          </button>
        </div>
      )}
    </Workspace.Provider>
  )
}

createRoot(document.getElementById('root')!).render(<App />)
