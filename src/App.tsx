import { useCallback, useEffect, useState } from 'react'
import type { Repo, User } from './lib/repo'
import type { Snapshot } from './lib/types'
import { periodFor, todayStr } from './lib/finance'
import { AuthScreen, SetupScreen } from './ui/Auth'
import { Home } from './ui/Home'
import { Movements } from './ui/Movements'
import { Investments } from './ui/Investments'
import { Settings } from './ui/Settings'
import { TxForm } from './ui/TxForm'

type Tab = 'inicio' | 'movimientos' | 'inversiones' | 'ajustes'

export default function App({ repo }: { repo: Repo }) {
  const [user, setUser] = useState<User | null | undefined>(undefined)
  const [snap, setSnap] = useState<Snapshot | null | undefined>(undefined)
  const [tab, setTab] = useState<Tab>('inicio')
  const [adding, setAdding] = useState(false)
  const [error, setError] = useState('')
  const [periodKey, setPeriodKey] = useState<string | null>(null)

  const reload = useCallback(async () => {
    try {
      const u = await repo.currentUser(); setUser(u)
      setSnap(u ? await repo.load() : null)
    } catch (e) { setError((e as Error).message) }
  }, [repo])

  useEffect(() => { void reload() }, [reload])
  useEffect(() => (user && snap ? repo.subscribe(() => void reload()) : undefined), [repo, user, snap?.household.id, reload]) // eslint-disable-line

  if (user === undefined || (user && snap === undefined)) return <div className="app center muted" style={{ paddingTop: 80 }}>Cargando…</div>
  if (!user) return <AuthScreen repo={repo} onDone={reload} />
  if (!snap) return <SetupScreen repo={repo} onDone={reload} />

  const startDay = snap.household.cycle_start_day
  const current = periodFor(todayStr(), startDay)
  const key = periodKey ?? current.key
  const me = snap.members.find(m => m.user_id === user.id)

  return (
    <div className="app">
      <header className="top">
        <h1>🏡 {snap.household.name}</h1>
        {repo.mode === 'demo' ? <span className="badge">Modo demo</span> : <span className="muted">Hola, {me?.display_name}</span>}
      </header>
      {error && <div className="err" onClick={() => setError('')}>{error}</div>}
      {tab === 'inicio' && <Home snap={snap} periodKey={key} setPeriodKey={setPeriodKey} />}
      {tab === 'movimientos' && <Movements snap={snap} repo={repo} periodKey={key} setPeriodKey={setPeriodKey} onChange={reload} />}
      {tab === 'inversiones' && <Investments snap={snap} repo={repo} userId={user.id} onChange={reload} />}
      {tab === 'ajustes' && <Settings snap={snap} repo={repo} user={user} onChange={reload} />}
      {tab !== 'ajustes' && tab !== 'inversiones' && <button className="fab" aria-label="Nuevo movimiento" onClick={() => setAdding(true)}>+</button>}
      {adding && <TxForm snap={snap} repo={repo} userId={user.id} onClose={() => setAdding(false)} onSaved={reload} />}
      <nav className="tabs"><div className="in">
        {([['inicio', '🏠', 'Inicio'], ['movimientos', '📒', 'Movimientos'], ['inversiones', '📈', 'Inversiones'], ['ajustes', '⚙️', 'Ajustes']] as const).map(([t, i, l]) => (
          <button key={t} className={tab === t ? 'on' : ''} onClick={() => setTab(t)}><span className="i">{i}</span>{l}</button>
        ))}
      </div></nav>
    </div>
  )
}
