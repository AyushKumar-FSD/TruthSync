import { useEffect, useRef, useState, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import {
  ArrowRight,
  History as Timeline,
  GitCompare,
  Bot,
  Home,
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
  Search,
  ShieldCheck,
  Sparkles,
  X,
} from 'lucide-react'
import '@fontsource-variable/inter'
import './styles.css'
import './upgrade.css'
import { ThemePicker } from './theme'
import { Intro } from './intro'
import { SessionBar, SessionDialog } from './own-documents'
import { TimeMachine, Impact } from './temporal'
import { Playground } from './playground'
import {
  showcase,
  connected,
  guestToken,
  guestDeadline,
  forgetSession,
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

function Side({ page, close }: { page: Page; close: () => void }) {
  const { summary, open, go } = useApp()
  return (
    <aside id="navigation" aria-label="Workspace navigation">
      <button className="icon drawer-close" aria-label="Close navigation" onClick={close}>
        <X />
      </button>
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
                {p === 'benchmarks' && <div className="nav-label">Tools</div>}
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
        <button
          className="help"
          onClick={() => {
            close()
            open({ kind: 'help' })
          }}
        >
          <CircleHelp />
          Help &amp; guide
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

function Content({ panel: p }: { panel: Panel }): ReactNode {
  const { space, open, go, summary } = useApp()
  switch (p.kind) {
    case 'start':
    case 'end':
      return <SessionDialog ending={p.kind === 'end'} />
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
            {summary.actor !== 'local' && !['visitor', 'guest'].includes(summary.role) && (
              <button className="btn" onClick={() => location.reload()}>
                Sign out
              </button>
            )}
          </div>
        </Modal>
      )
  }
}

const mobileLayout = matchMedia('(max-width: 900px)')

function App() {
  const [hash, route] = useState(location.hash.slice(1))
  const [dest, query = ''] = hash.split('?')
  const page = Object.hasOwn(pages, dest) ? (dest as Page) : 'home'
  const [space, switchTo] = useState<Space>(() => {
    if (guestToken() && sessionStorage.getItem('truthsync-private')) return 'workspace'
    return !showcase && localStorage.getItem('truthsync-space') === 'workspace'
      ? 'workspace'
      : 'demo'
  })
  const [menu, setMenu] = useState(false)
  const [mobile, setMobile] = useState(mobileLayout.matches)
  const [drawerOpen, setDrawerOpen] = useState(false)
  const [collapsed, setCollapsed] = useState(
    () => localStorage.getItem('truthsync-sidebar') === 'closed',
  )
  const menuButton = useRef<HTMLButtonElement>(null)
  const visible = mobile ? drawerOpen : !collapsed

  function toggleSidebar() {
    if (mobile) {
      setDrawerOpen(!drawerOpen)
    } else {
      localStorage.setItem('truthsync-sidebar', collapsed ? 'open' : 'closed')
      setCollapsed(!collapsed)
    }
  }

  useEffect(() => {
    function resize() {
      setDrawerOpen(false)
      setMobile(mobileLayout.matches)
    }
    mobileLayout.addEventListener('change', resize)
    return () => mobileLayout.removeEventListener('change', resize)
  }, [])
  useEffect(() => {
    if (!drawerOpen) return
    document.querySelector<HTMLButtonElement>('.drawer-close')?.focus()
    return () => menuButton.current?.focus()
  }, [drawerOpen])

  const [days, setDays] = useState(14)
  const [version, bump] = useState(0)
  const [toast, say] = useState('')
  const [panel, open] = useState<Panel | null>(null)
  const [locked, setLocked] = useState(false)
  const [live, setLive] = useState<boolean>()
  useEffect(() => {
    if (showcase) connected.then(setLive)
  }, [])
  const privateSpace = space === 'workspace' && !!guestToken()
  const base = privateSpace ? '/api/temporary' : '/api/' + space
  const { data: summary, error } = useData<Summary>(base + '/summary?days=' + days, version)
  function selectSpace(next: Space, destination: Page = 'overview') {
    if (summary?.role === 'visitor' && next === 'workspace' && !guestToken()) {
      setMenu(false)
      open({ kind: 'start' })
      return
    }
    if (guestToken() && next === 'workspace') {
      sessionStorage.setItem('truthsync-private', '1')
    } else {
      sessionStorage.removeItem('truthsync-private')
      if (!showcase) localStorage.setItem('truthsync-space', next)
    }
    switchTo(next)
    go(destination)
  }

  function go(dest: Page, q = '') {
    // The landing page comparison always refers to the sample refund policy.
    if (page === 'home' && dest === 'impact') {
      switchTo('demo')
      sessionStorage.removeItem('truthsync-private')
      if (!showcase) localStorage.setItem('truthsync-space', 'demo')
      q = 'id=2'
    }
    location.hash = dest + (q ? '?' + q : '')
    setDrawerOpen(false)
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
      setDrawerOpen(false)
      setMenu(false)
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
        setDrawerOpen(false)
      }
    }
    window.addEventListener('hashchange', onHash)
    window.addEventListener('locked', auth)
    window.addEventListener('keydown', keys)
    return () => {
      window.removeEventListener('hashchange', onHash)
      window.removeEventListener('locked', auth)
      window.removeEventListener('keydown', keys)
    }
  }, [])
  const local = summary && !['visitor', 'guest'].includes(summary.role)
  useEffect(() => {
    if (!local) return
    const timer = setInterval(() => {
      if (!document.hidden) refresh()
    }, 60000)
    return () => clearInterval(timer)
  }, [local])
  const deadline = guestDeadline()
  useEffect(() => {
    function ended() {
      if (privateSpace) {
        switchTo('demo')
        go('overview')
        say('Private workspace ended. You’re back in the sample workspace.')
      }
    }
    window.addEventListener('session-ended', ended)
    const timer = deadline
      ? setTimeout(forgetSession, Math.max(0, deadline - Date.now()))
      : undefined
    return () => {
      clearTimeout(timer)
      window.removeEventListener('session-ended', ended)
    }
  }, [deadline, privateSpace])
  useEffect(() => {
    document.title =
      page === 'home' ? 'TruthSync · Verify AI answers' : pages[page] + ' · TruthSync'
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
          <div className="actions">
            <button className="btn" onClick={() => refresh()}>
              Retry
            </button>
            {privateSpace && (
              <button className="link" onClick={() => selectSpace('demo')}>
                Back to samples
              </button>
            )}
          </div>
        )}
      </main>
    )
  return (
    <Workspace.Provider
      value={{
        base,
        space,
        summary,
        version,
        days,
        setDays,
        go,
        open,
        query,
        refresh,
        selectSpace,
      }}
    >
      {page === 'home' ? (
        <>
          {privateSpace && <SessionBar />}
          <Intro />
        </>
      ) : (
        <div className={visible ? 'shell' : 'shell collapsed'}>
          {visible && <Side page={page} close={() => setDrawerOpen(false)} />}
          {drawerOpen && (
            <div className="shade" aria-hidden="true" onClick={() => setDrawerOpen(false)} />
          )}
          <div className="workspace" inert={drawerOpen}>
            <header className="topbar">
              <button
                ref={menuButton}
                aria-label="Toggle navigation"
                aria-controls={visible ? 'navigation' : undefined}
                aria-expanded={visible}
                className="icon toggle"
                onClick={toggleSidebar}
              >
                <Menu />
              </button>
              <i className="divider" />
              <div className="switcher">
                <button onClick={() => setMenu(!menu)} aria-expanded={menu}>
                  <Building2 /> {summary.role === 'visitor' ? 'Sample workspace' : spaces[space]}{' '}
                  <ChevronDown />
                </button>
                {menu && (
                  <>
                    <button
                      className="dismiss"
                      aria-label="Close menu"
                      onClick={() => setMenu(false)}
                    />
                    <div className="menu card">
                      {(Object.keys(spaces) as Space[]).map((s) => (
                        <button
                          key={s}
                          aria-current={s === space ? 'true' : undefined}
                          onClick={() =>
                            selectSpace(s, s === 'workspace' ? 'knowledge' : 'overview')
                          }
                        >
                          {s === 'demo' ? <Sparkles /> : <Boxes />}
                          {s === 'demo' && ['guest', 'visitor'].includes(summary.role)
                            ? 'Sample workspace'
                            : spaces[s]}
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
              <ThemePicker />
              {summary.actor !== 'local' && !['visitor', 'guest'].includes(summary.role) && (
                <button
                  className="avatar"
                  aria-label="Account and settings"
                  onClick={() => open({ kind: 'profile' })}
                >
                  {summary.role.slice(0, 2).toUpperCase()}
                </button>
              )}
            </header>
            {privateSpace && <SessionBar />}
            <main key={space + hash}>
              {showcase && !privateSpace && ['lab', 'time', 'api'].includes(page) && (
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
