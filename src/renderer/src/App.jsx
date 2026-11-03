import { useEffect, useState, useCallback, useRef } from 'react'
import SessionTile from './components/SessionTile.jsx'
import FocusedSession from './components/FocusedSession.jsx'
import LcarsLayout from './components/LcarsLayout.jsx'
import NewSession from './components/NewSession.jsx'
import LinksPanel from './components/LinksPanel.jsx'
import SummaryPanel from './components/SummaryPanel.jsx'
import DiffPanel from './components/DiffPanel.jsx'
import ChecklistPanel from './components/ChecklistPanel.jsx'
import ProcessesPanel from './components/ProcessesPanel.jsx'
import WorkLogPanel from './components/WorkLogPanel.jsx'
import UpdatePanel from './components/UpdatePanel.jsx'
import Settings, { bgUrl } from './components/Settings.jsx'
import ViewsDialog from './components/ViewsDialog.jsx'
import NowPlaying from './components/NowPlaying.jsx'
import { applyTheme } from './themes.js'
import { SkinContext } from './components/SkinFrame.jsx'
import { ipcError } from './lib/format.js'

/**
 * Look and feel, all deck-wide. Tile height is a setting rather than a drag
 * handle per tile: ragged rows in a grid help nobody.
 */
const LINES = { small: 4, medium: 8, large: 14 }
const TILE_FONT = { small: '0.6rem', medium: '0.685rem', large: '0.8rem' }
const TERM_FONT = { small: 11, medium: 12.5, large: 14.5 }
const DIM = { subtle: '55%', medium: '75%', strong: '90%' }
const DEFAULTS = {
  theme: 'default',
  mode: 'system',
  skin: 'plain',
  density: 'small',
  tileFont: 'medium',
  termFont: 'medium',
  termFontFamily: '',
  background: { path: null, dim: 'medium' },
  tileOpacity: 1,
  // Session time only — not testing, reviews or work outside Claude — so it is
  // opt-in rather than shown as if it were the time spent on a ticket.
  worklogTimes: false,
  // Saved pages with a button of their own: [{ id, label, url }].
  views: [],
  // Spotify / Apple Music in the title bar. Opt-in: turning it on is what lets
  // macOS ask for Automation permission at all.
  nowPlaying: false
}

const prefersDark = () => window.matchMedia?.('(prefers-color-scheme: dark)').matches ?? false
const resolveMode = (mode) => (mode === 'system' ? (prefersDark() ? 'dark' : 'light') : mode)

function readSettings() {
  try {
    const saved = { ...DEFAULTS, ...JSON.parse(localStorage.getItem('deck.appearance') ?? '{}') }
    // Themes used to be single-mode, with 'system' as a theme name.
    if (saved.theme === 'system' || saved.theme === 'light' || saved.theme === 'dark') {
      return { ...saved, theme: 'default', mode: saved.theme === 'system' ? 'system' : saved.theme }
    }
    return saved
  } catch {
    return { ...DEFAULTS }
  }
}

export default function App() {
  const [sessions, setSessions] = useState([])
  // All selection keys on `uid`: a session's `id` can change underneath it.
  const [focusedUid, setFocusedUid] = useState(null)
  const [picking, setPicking] = useState(false)
  const [links, setLinks] = useState(null) // { uid, kind: 'pages' | 'prs' }
  const [diffUid, setDiffUid] = useState(null)
  const [summaryUid, setSummaryUid] = useState(null)
  const [todoUid, setTodoUid] = useState(null)
  const [procUid, setProcUid] = useState(null)
  const [worklogOpen, setWorklogOpen] = useState(false)
  const [settings, setSettings] = useState(readSettings)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [launchError, setLaunchError] = useState(null)
  const [update, setUpdate] = useState({ status: 'idle' })
  const [updateOpen, setUpdateOpen] = useState(false)
  const [browserState, setBrowserState] = useState({})
  const [viewsOpen, setViewsOpen] = useState(false)

  useEffect(() => {
    window.deck.updateState().then(setUpdate)
    const offState = window.deck.onUpdate(setUpdate)
    const offOpen = window.deck.onUpdateOpen(() => setUpdateOpen(true))
    const offSettings = window.deck.onSettingsOpen(() => setSettingsOpen(true))
    return () => {
      offState()
      offOpen()
      offSettings()
    }
  }, [])

  useEffect(() => {
    window.deck.sessions().then(setSessions)
    return window.deck.onSessions(setSessions)
  }, [])

  useEffect(() => {
    window.deck.browserState?.().then(setBrowserState)
    return window.deck.onBrowser?.(setBrowserState)
  }, [])

  useEffect(() => {
    try {
      localStorage.setItem('deck.appearance', JSON.stringify(settings))
    } catch {}
    applyTheme(settings.theme, resolveMode(settings.mode))
    // 'system' stays 'system', so the panes keep following the OS with it.
    window.deck.setColorScheme?.(settings.mode)
    const root = document.documentElement
    // Shapes only (skins.css); colours stay the theme's.
    if (settings.skin && settings.skin !== 'plain') root.dataset.skin = settings.skin
    else delete root.dataset.skin
    root.style.setProperty('--tile-font', TILE_FONT[settings.tileFont] ?? TILE_FONT.medium)
    // The scrim keeps tiles readable over a busy image; with no image it is the
    // page colour at full strength.
    const bg = settings.background ?? DEFAULTS.background
    root.style.setProperty('--bg-image', bg.path ? `url("${bgUrl(bg.path)}")` : 'none')
    root.style.setProperty('--bg-dim', bg.path ? (DIM[bg.dim] ?? DIM.medium) : '100%')
    root.style.setProperty('--tile-alpha', `${Math.round((settings.tileOpacity ?? 1) * 100)}%`)
  }, [settings])

  useEffect(() => {
    window.deck.setMediaEnabled(settings.nowPlaying === true)
  }, [settings.nowPlaying])

  // Follow the OS while the mode is "system".
  useEffect(() => {
    if (settings.mode !== 'system') return
    const mq = window.matchMedia('(prefers-color-scheme: dark)')
    const onChange = () => applyTheme(settings.theme, resolveMode('system'))
    mq.addEventListener('change', onChange)
    return () => mq.removeEventListener('change', onChange)
  }, [settings.mode, settings.theme])

  useEffect(() => {
    // Close the topmost layer only, so Esc in a panel opened from the focused
    // view returns to the terminal instead of dismissing both.
    const onKey = (e) => {
      if (e.key !== 'Escape') return
      if (links) return setLinks(null)
      if (summaryUid) return setSummaryUid(null)
      if (diffUid) return setDiffUid(null)
      if (todoUid) return setTodoUid(null)
      if (procUid) return setProcUid(null)
      if (viewsOpen) return setViewsOpen(false)
      if (updateOpen) return setUpdateOpen(false)
      if (worklogOpen) return setWorklogOpen(false)
      if (settingsOpen) return setSettingsOpen(false)
      if (picking) return setPicking(false)
      // The console's terminal is part of the screen, not a layer: there Esc
      // belongs to Claude, which uses it to interrupt.
      if (settings.skin === 'lcars') return
      setFocusedUid(null)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [links, summaryUid, diffUid, todoUid, procUid, viewsOpen, updateOpen, worklogOpen, settingsOpen, picking, settings.skin])

  const reopen = useCallback(async (uid) => {
    try {
      const id = await window.deck.resume(uid)
      if (id) setFocusedUid(id)
    } catch (err) {
      setLaunchError(ipcError(err))
    }
  }, [])

  // These throw on failure, and the picker stays open to show why.
  const launch = useCallback(async (projectId) => {
    const uid = await window.deck.launch(projectId)
    setPicking(false)
    setFocusedUid(uid)
  }, [])

  const launchDirectory = useCallback(async (dir) => {
    const uid = await window.deck.launchDirectory(dir)
    setPicking(false)
    setFocusedUid(uid)
  }, [])

  // A plain shell, in the folder of the session on screen (or home).
  const launchShell = useCallback(async (dir) => {
    try {
      setFocusedUid(await window.deck.launchShell(dir ?? null))
    } catch (err) {
      setLaunchError(ipcError(err))
    }
  }, [])

  const openView = useCallback(async (view) => {
    try {
      setFocusedUid(await window.deck.openView(view))
    } catch (err) {
      setLaunchError(ipcError(err))
    }
  }, [])

  const resumeConversation = useCallback(async (id) => {
    const uid = await window.deck.resumeConversation(id)
    setPicking(false)
    setFocusedUid(uid)
  }, [])

  const byUid = (uid) => sessions.find((s) => s.uid === uid) ?? null
  const focused = byUid(focusedUid)
  const linksSession = links && byUid(links.uid)
  const diffSession = byUid(diffUid)
  const summarySession = byUid(summaryUid)
  const todoSession = byUid(todoUid)
  const procSession = byUid(procUid)
  const running = sessions.filter((s) => s.attached || (s.external && s.status !== 'closed')).length
  const waiting = sessions.filter((s) => s.status === 'needs-you').length
  const lines = LINES[settings.density] ?? LINES.small
  const lcars = settings.skin === 'lcars'

  // On the console, a session that starts needing you takes the empty viewer
  // by itself. Never over one you are looking at, and only on the change: a
  // deliberate Standby while something waits stays standby.
  const firstWaiting = sessions.find((s) => s.status === 'needs-you')?.uid ?? null
  const lastWaiting = useRef(null)
  useEffect(() => {
    if (lcars && !focusedUid && firstWaiting && firstWaiting !== lastWaiting.current) setFocusedUid(firstWaiting)
    lastWaiting.current = firstWaiting
  }, [lcars, firstWaiting])
  // Browser pages are native views drawn above the HTML, so they step aside
  // whenever anything is layered over the session.
  const obscured = Boolean(
    picking || links || diffUid || summaryUid || todoUid || procUid || viewsOpen || worklogOpen || updateOpen || settingsOpen
  )
  const browserFor = (s) => (s ? (browserState[s.uid] ?? null) : null)
  const termFont = TERM_FONT[settings.termFont] ?? TERM_FONT.medium
  const themeKey = `${settings.theme}:${settings.mode}`

  const handlers = (s) => ({
    onShowPages: () => setLinks({ uid: s.uid, kind: 'pages' }),
    onShowPrs: () => setLinks({ uid: s.uid, kind: 'prs' }),
    onShowDiff: () => setDiffUid(s.uid),
    onShowSummary: () => setSummaryUid(s.uid),
    onShowTodos: () => setTodoUid(s.uid),
    onShowProcesses: () => setProcUid(s.uid),
    onReopen: () => reopen(s.uid)
  })

  return (
    <SkinContext.Provider value={settings.skin ?? 'plain'}>
      <div className="app">
        {lcars ? (
          <LcarsLayout
            sessions={sessions}
            focused={focused}
            onSelect={setFocusedUid}
            onNew={() => setPicking(true)}
            onShell={() => launchShell(focused?.cwd)}
            views={settings.views ?? []}
            onOpenView={openView}
            onManageViews={() => setViewsOpen(true)}
            onSettings={() => setSettingsOpen(true)}
            onWorklog={() => setWorklogOpen(true)}
            onUpdate={() => {
              setUpdateOpen(true)
              if (!['available', 'downloading', 'ready'].includes(update.status)) window.deck.checkForUpdate()
            }}
            update={update}
            launchError={launchError}
            onDismissError={() => setLaunchError(null)}
            browser={browserFor(focused)}
            obscured={obscured}
            fontSize={termFont}
            fontFamily={settings.termFontFamily}
            theme={themeKey}
            handlers={handlers}
          />
        ) : (
          <>
            <header className="titlebar">
              <div className="tbside">
                <span className="wintitle">Session Deck</span>
                <span className="wincount">
                  {running} running{waiting > 0 && ` · ${waiting} waiting`}
                </span>
              </div>
              <div className="tbcenter">
                <NowPlaying />
              </div>
              <div className="tbside tbside--end">
                {['available', 'downloading', 'ready'].includes(update.status) && (
                  <button className="closeb titlebtn updatebtn" type="button" onClick={() => setUpdateOpen(true)}>
                    {update.status === 'ready' ? 'Restart to update' : `Update to ${update.latest}`}
                  </button>
                )}
                <button className="closeb titlebtn" type="button" onClick={() => setWorklogOpen(true)}>
                  Worked on
                </button>
                <button className="closeb titlebtn" type="button" onClick={() => setSettingsOpen(true)} title="Theme, skin, text sizes, ticket links and updates">
                  Settings
                </button>
                <button className="closeb titlebtn" type="button" onClick={() => launchShell(focused?.cwd)} title="A plain shell, without Claude">
                  Terminal
                </button>
                <button className="newbtn" type="button" onClick={() => setPicking(true)}>
                  + New session
                </button>
              </div>
            </header>

            {launchError && (
              <div className="alertbar launcherror" role="alert">
                <div className="q">
                  <b>Could not start the session</b>
                  {launchError}
                </div>
                <button className="closeb" type="button" onClick={() => setLaunchError(null)}>
                  Dismiss
                </button>
              </div>
            )}

            {sessions.length === 0 ? (
              <div className="empty">
                <p>No sessions yet.</p>
                <button className="newbtn" type="button" onClick={() => setPicking(true)}>
                  Start a session
                </button>
              </div>
            ) : (
              <div className="deck">
                {sessions.map((s) => (
                  <SessionTile key={s.uid} session={s} lines={lines} onOpen={() => setFocusedUid(s.uid)} {...handlers(s)} />
                ))}
              </div>
            )}
          </>
        )}

        {picking && (
          <NewSession onPickSite={launch} onPickDirectory={launchDirectory} onResume={resumeConversation} onClose={() => setPicking(false)} />
        )}
        {focused && !lcars && (
          <FocusedSession
            session={focused}
            browser={browserFor(focused)}
            obscured={obscured}
            fontSize={termFont}
            fontFamily={settings.termFontFamily}
            theme={themeKey}
            onClose={() => setFocusedUid(null)}
            {...handlers(focused)}
          />
        )}
        {/* After the focused view, so a panel opened from it stacks on top. */}
        {summarySession && <SummaryPanel session={summarySession} onClose={() => setSummaryUid(null)} />}
        {diffSession && <DiffPanel session={diffSession} onClose={() => setDiffUid(null)} />}
        {todoSession && <ChecklistPanel session={todoSession} onClose={() => setTodoUid(null)} />}
        {procSession && <ProcessesPanel session={procSession} onClose={() => setProcUid(null)} />}
        {viewsOpen && (
          <ViewsDialog
            views={settings.views ?? []}
            onChange={(views) => setSettings((prev) => ({ ...prev, views }))}
            onClose={() => setViewsOpen(false)}
          />
        )}
        {worklogOpen && <WorkLogPanel showTimes={settings.worklogTimes} onClose={() => setWorklogOpen(false)} />}
        {updateOpen && <UpdatePanel state={update} running={sessions.filter((s) => s.attached).length} onClose={() => setUpdateOpen(false)} />}
        {settingsOpen && (
          <Settings
            settings={settings}
            onChange={(patch) => setSettings((prev) => ({ ...prev, ...patch }))}
            onClose={() => setSettingsOpen(false)}
            version={update.current}
            onCheckUpdates={() => {
              setSettingsOpen(false)
              setUpdateOpen(true)
              window.deck.checkForUpdate()
            }}
          />
        )}
        {linksSession && (
          <LinksPanel
            kind={links.kind}
            project={linksSession.project}
            projectKey={linksSession.projectKey}
            items={links.kind === 'prs' ? linksSession.pullRequests : linksSession.testPages}
            onClose={() => setLinks(null)}
          />
        )}
      </div>
    </SkinContext.Provider>
  )
}
