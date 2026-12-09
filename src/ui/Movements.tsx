import { useState } from 'react'
import type { Repo } from '../lib/repo'
import type { Snapshot } from '../lib/types'
import { fmt, inPeriod } from '../lib/finance'
import { PeriodNav, currentPeriod } from './Period'
import { FixedSheet } from './Fixed'

export function Movements({ snap, repo, userId, anchor, setAnchor, onChange }: { snap: Snapshot; repo: Repo; userId: string; anchor: string; setAnchor: (k: string) => void; onChange: () => void }) {
  const [err, setErr] = useState('')
  const [fixed, setFixed] = useState(false)
  const [filter, setFilter] = useState<'todos' | 'hogar' | 'personal' | 'ingreso'>('todos')
  const hist = snap.household.cycle_history ?? []
  const p = currentPeriod(hist, anchor)
  const list = snap.transactions.filter(t => inPeriod(t.date, p)).filter(t =>
    filter === 'todos' || (filter === 'ingreso' ? t.kind === 'ingreso' : t.kind === 'gasto' && t.scope === filter))
  const name = (id: string) => snap.members.find(m => m.user_id === id)?.display_name ?? '—'
  const cat = (id: string | null) => snap.categories.find(c => c.id === id)
  async function del(id: string) {
    if (!window.confirm('¿Eliminar este movimiento?')) return
    setErr('')
    try { await repo.remove('transactions', id); onChange() } catch (e) { setErr((e as Error).message) }
  }
  return (
    <>
      <PeriodNav period={p} history={hist} set={setAnchor} />
      {err && <div className="err">{err}</div>}
      <button className="btn secondary block" style={{ marginTop: 0, marginBottom: 12 }} onClick={() => setFixed(true)}>📌 Fijos de cada mes ({snap.recurringItems.filter(i => i.active).length})</button>
      {fixed && <FixedSheet snap={snap} repo={repo} userId={userId} onClose={() => setFixed(false)} onChange={onChange} />}
      <div className="seg" style={{ marginBottom: 12 }}>
        {(['todos', 'hogar', 'personal', 'ingreso'] as const).map(f => <button key={f} className={filter === f ? 'on' : ''} onClick={() => setFilter(f)}>{f === 'ingreso' ? 'Ingresos' : f[0].toUpperCase() + f.slice(1)}</button>)}
      </div>
      <div className="card">
        {list.length === 0 && <p className="muted center">No hay movimientos en este periodo. Toca + para agregar.</p>}
        {list.map(t => (
          <div className="tx" key={t.id}>
            <div className="ic">{cat(t.category_id)?.icon ?? '•'}</div>
            <div className="body">
              <div>{t.recurring_id ? '📌 ' : ''}{t.description || cat(t.category_id)?.name || 'Movimiento'}</div>
              <div className="muted xs">{t.date} · {t.kind === 'ingreso' ? 'Recibió' : 'Pagó'} {name(t.user_id)} · <span className={'chip ' + (t.kind === 'ingreso' ? 'ingreso' : t.scope)}>{t.kind === 'ingreso' ? 'Ingreso' : t.scope === 'hogar' ? 'Hogar' : 'Personal'}</span></div>
            </div>
            <div className="center">
              <strong className={t.kind === 'ingreso' ? 'pos' : ''}>{t.kind === 'ingreso' ? '+' : '−'}{fmt(t.amount)}</strong>
              {(!t.created_by || t.created_by === userId) && <div><button className="linkbtn xs" onClick={() => del(t.id)}>eliminar</button></div>}
            </div>
          </div>
        ))}
      </div>
    </>
  )
}
