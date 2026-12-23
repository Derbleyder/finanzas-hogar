import { useCallback, useEffect, useRef, useState } from 'react'
import type { Repo, User } from './lib/repo'
import type { Snapshot } from './lib/types'
import { periodAt, todayStr } from './lib/finance'
import { AuthScreen, NewPasswordScreen, SetupScreen } from './ui/Auth'
import { Home } from './ui/Home'
import { Movements } from './ui/Movements'
import { Investments } from './ui/Investments'
import { Settings } from './ui/Settings'
import { TxForm } from './ui/TxForm'
import { NoticeBanner, useNotices } from './ui/Notices'

type Tab = 'inicio' | 'movimientos' | 'inversiones' | 'ajustes'

export default function App({ repo }: { repo: Repo }) {
  const [user, setUser] = useState<User | null | undefined>(undefined)
  const [snap, setSnap] = useState<Snapshot | null | undefined>(undefined)
  const [tab, setTab] = useState<Tab>('inicio')
  const [adding, setAdding] = useState(false)
  const [error, setError] = useState('')
  const [anchor, setAnchor] = useState<string>(todayStr())

  const applied = useRef('')
  const reload = useCallback(async () => {
    try {
      const u = await repo.currentUser(); setUser(u)
      let s = u ? await repo.load() : null
      // Carga los fijos del periodo actual (una vez por periodo y sesión; el servidor evita duplicados)
      if (s) {
        const p = periodAt(s.household.cycle_history ?? [], todayStr())
        if (applied.current !== p.start) {
          applied.current = p.start
          try { if (await repo.applyRecurring(p.start, p.end) > 0) s = await repo.load() } catch { /* sin conexión: se intenta luego */ }
        }
      }
      setSnap(s)
    } catch (e) { setError((e as Error).message); setSnap(prev => prev ?? undefined) }
  }, [repo])

  useEffect(() => { void reload() }, [reload])
  useEffect(() => (user && snap ? repo.subscribe(() => void reload()) : undefined), [repo, user, snap?.household.id, reload]) // eslint-disable-line

  if (user === undefined || (user && snap === undefined)) return error
    ? <div className="app"><div className="card center" style={{ marginTop: 60 }}><div style={{ fontSize: 40 }}>⚠️</div><h2>No pudimos cargar tus datos</h2><div className="err">{error}</div>
        <button className="btn block" onClick={() => { setError(''); void reload() }}>Reintentar</button>
        <button className="linkbtn" style={{ marginTop: 14 }} onClick={async () => { await repo.signOut(); setError(''); setSnap(undefined); void reload() }}>Cerrar sesión</button></div></div>
    : <div className="app center muted" style={{ paddingTop: 80 }}>Cargando…</div>
  if (!user) return <AuthScreen repo={repo} onDone={reload} />
  if (repo.recovery) return <NewPasswordScreen repo={repo} onDone={reload} />
  if (!snap) return <SetupScreen repo={repo} onDone={reload} />

  return <Main repo={repo} user={user} snap={snap} reload={reload} error={error} setError={setError} tab={tab} setTab={setTab} adding={adding} setAdding={setAdding} anchor={anchor} setAnchor={setAnchor} />
}

function Main({ repo, user, snap, reload, error, setError, tab, setTab, adding, setAdding, anchor, setAnchor }: {
  repo: Repo; user: User; snap: Snapshot; reload: () => void; error: string; setError: (s: string) => void; tab: Tab; setTab: (t: Tab) => void
  adding: boolean; setAdding: (b: boolean) => void; anchor: string; setAnchor: (s: string) => void
}) {
  const notices = useNotices(snap, user.id)
  const me = snap.members.find(m => m.user_id === user.id)
  // Página con la que abre Movimientos: el hogar, o una persona si se llega desde Inicio
  const [view, setView] = useState('hogar')
  const go = (t: Tab, v = 'hogar') => { setView(v); setTab(t); window.scrollTo(0, 0) }

  return (
    <div className="app">
      <header className="top">
        <h1>🏡 {snap.household.name}</h1>
        {repo.mode === 'demo' ? <span className="badge">Modo demo</span> : <span className="muted">Hola, {me?.display_name}</span>}
      </header>
      {error && <div className="err" onClick={() => setError('')}>{error}</div>}
      <NoticeBanner snap={snap} items={notices.items} markSeen={notices.markSeen} />
      {tab === 'inicio' && <Home snap={snap} anchor={anchor} setAnchor={setAnchor} go={(t, v) => go(t as Tab, v)} repo={repo} userId={user.id} onChange={reload} />}
      {tab === 'movimientos' && <Movements snap={snap} repo={repo} userId={user.id} anchor={anchor} setAnchor={setAnchor} onChange={reload} initialView={view} />}
      {tab === 'inversiones' && <Investments snap={snap} repo={repo} userId={user.id} onChange={reload} />}
      {tab === 'ajustes' && <Settings snap={snap} repo={repo} user={user} onChange={reload} />}
      {tab !== 'ajustes' && tab !== 'inversiones' && <button className="fab" aria-label="Nuevo movimiento" onClick={() => setAdding(true)}>+</button>}
      {adding && <TxForm snap={snap} repo={repo} userId={user.id} onClose={() => setAdding(false)} onSaved={reload} />}
      <nav className="tabs"><div className="in">
        {([['inicio', '🏠', 'Inicio'], ['movimientos', '📒', 'Movimientos'], ['inversiones', '📈', 'Inversiones'], ['ajustes', '⚙️', 'Ajustes']] as const).map(([t, i, l]) => (
          <button key={t} className={tab === t ? 'on' : ''} onClick={() => go(t)}><span className="i">{i}</span>{l}</button>
        ))}
      </div></nav>
    </div>
  )
}
