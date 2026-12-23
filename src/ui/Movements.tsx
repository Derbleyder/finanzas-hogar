import { useState } from 'react'
import type { Repo } from '../lib/repo'
import type { Snapshot } from '../lib/types'
import { fmt, inPeriod, prevPeriod, spendingBreakdown, summarize } from '../lib/finance'
import { SpendingChart } from './Charts'
import { MemberCard } from './Home'
import { PeriodNav, currentPeriod } from './Period'
import { FixedSheet } from './Fixed'
import { TxForm } from './TxForm'
import type { Transaction } from '../lib/types'

export function Movements({ snap, repo, userId, anchor, setAnchor, onChange, initialView = 'hogar' }: { snap: Snapshot; repo: Repo; userId: string; anchor: string; setAnchor: (k: string) => void; onChange: () => void; initialView?: string }) {
  const [err, setErr] = useState('')
  const [fixed, setFixed] = useState(false)
  const [editing, setEditing] = useState<Transaction | null>(null)
  // Una página para el hogar (gastos compartidos) y una por persona (sus ingresos y gastos personales)
  const people = [...snap.members].sort((a, b) => (a.user_id === userId ? -1 : b.user_id === userId ? 1 : 0))
  const [view, setView] = useState<string>(initialView)
  const hist = snap.household.cycle_history ?? []
  const p = currentPeriod(hist, anchor)
  const inP = snap.transactions.filter(t => inPeriod(t.date, p))
  const list = view === 'hogar' ? inP.filter(t => t.scope === 'hogar') : inP.filter(t => t.user_id === view && (t.kind === 'ingreso' || t.scope === 'personal'))
  // Agrupado por tipo y categoría; al tocar un grupo se abren sus movimientos
  const [open, setOpen] = useState<Set<string>>(new Set())
  const toggle = (k: string) => setOpen(o => { const n = new Set(o); if (n.has(k)) n.delete(k); else n.add(k); return n })
  const groups = [...list.reduce((m, t) => { const k = t.kind + '|' + (t.category_id ?? ''); m.set(k, [...(m.get(k) ?? []), t]); return m }, new Map<string, Transaction[]>())]
    .map(([key, items]) => { const c = snap.categories.find(x => x.id === items[0].category_id); return { key, kind: items[0].kind, items, icon: c?.icon ?? '•', name: c?.name ?? (items[0].kind === 'ingreso' ? 'Otros ingresos' : 'Sin categoría'), total: items.reduce((a, t) => a + Number(t.amount), 0) } })
    .sort((x, y) => (x.kind === y.kind ? y.total - x.total : x.kind === 'ingreso' ? -1 : 1))
  const sum = (xs: typeof list) => xs.reduce((a, t) => a + Number(t.amount), 0)
  const pays = (snap.settlements ?? []).filter(x => inPeriod(x.date, p))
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
      {editing && <TxForm snap={snap} repo={repo} userId={userId} editing={editing} onClose={() => setEditing(null)} onSaved={onChange} />}
      {fixed && <FixedSheet snap={snap} repo={repo} userId={userId} onClose={() => setFixed(false)} onChange={onChange} />}
      <div className="seg" style={{ marginBottom: 12 }}>
        <button className={view === 'hogar' ? 'on' : ''} onClick={() => setView('hogar')}>🏠 Hogar</button>
        {people.map(m => <button key={m.user_id} className={view === m.user_id ? 'on' : ''} onClick={() => setView(m.user_id)}>👤 {m.user_id === userId ? `Yo (${m.display_name})` : m.display_name}</button>)}
      </div>
      {view !== 'hogar' && (() => { const ms = summarize(p, snap.members, snap.incomeBases, snap.transactions, snap.investmentExpenses, snap.investments, snap.investmentUnits, snap.settlements ?? []).members.find(x => x.user_id === view); return ms ? <MemberCard m={ms} snap={snap} p={p} title={`Resumen de ${ms.name}`} /> : null })()}
      {view !== 'hogar' && <div className="card"><h2>{view === userId ? '¿En qué gasto yo?' : `¿En qué gasta ${name(view)}?`}</h2>
        <SpendingChart key={view} rows={spendingBreakdown(snap.transactions, p, prevPeriod(hist, p), { user: view })} cats={snap.categories} prevLabel={prevPeriod(hist, p).label} />
      </div>}
      {view === 'hogar' && <div className="grid2" style={{ marginBottom: 12 }}>
        <><div className="tile teal"><div className="lbl">Ingresos de nómina</div><div className="val">{fmt(sum(list.filter(t => t.kind === 'ingreso')))}</div></div>
              <div className="tile coral"><div className="lbl">Gastos compartidos</div><div className="val">{fmt(sum(list.filter(t => t.kind === 'gasto')))}</div></div></>
      </div>}
      <div className="card">
        {list.length === 0 && <p className="muted center">No hay movimientos en este periodo. Toca + para agregar.</p>}
        {groups.map(g => {
          const k = g.key, isOpen = open.has(k)
          return <div key={k}>
            <button type="button" className="grp" onClick={() => toggle(k)} aria-expanded={isOpen}>
              <span className="ic">{g.icon}</span>
              <span className="body"><strong>{g.name}</strong><span className="muted xs"> · {g.items.length} {g.items.length === 1 ? 'movimiento' : 'movimientos'}</span></span>
              <strong className={g.kind === 'ingreso' ? 'pos' : 'neg'}>{g.kind === 'ingreso' ? '+' : '−'}{fmt(g.total)}</strong>
              <span className="muted">{isOpen ? '▾' : '▸'}</span>
            </button>
            {isOpen && <div className="grp-items">{g.items.map(t => (
          <div className="tx" key={t.id}>
            <div className="ic">{cat(t.category_id)?.icon ?? '•'}</div>
            <div className="body">
              <div>{t.recurring_id ? '📌 ' : ''}{t.description || cat(t.category_id)?.name || 'Movimiento'}</div>
              <div className="muted xs">{t.date} · {t.kind === 'ingreso' ? 'Recibió' : 'Pagó'} {name(t.user_id)} · <span className={'chip ' + (t.kind === 'ingreso' ? 'ingreso' : t.scope)}>{t.kind === 'ingreso' ? (t.scope === 'hogar' ? 'Nómina' : 'Ingreso extra') : t.scope === 'hogar' ? 'Hogar' : 'Personal'}</span></div>
            </div>
            <div className="center">
              <strong className={t.kind === 'ingreso' ? 'pos' : 'neg'}>{t.kind === 'ingreso' ? '+' : '−'}{fmt(t.amount)}</strong>
              {(!t.created_by || t.created_by === userId)
                ? <div className="xs" style={{ whiteSpace: 'nowrap' }}><button className="linkbtn xs" onClick={() => setEditing(t)}>editar</button> · <button className="linkbtn xs" onClick={() => del(t.id)}>eliminar</button></div>
                : <div className="muted xs">lo registró {name(t.created_by)}</div>}
            </div>
          </div>
            ))}</div>}
          </div>
        })}
        {view === 'hogar' && pays.length > 0 && <button type="button" className="grp" onClick={() => toggle('pagos')} aria-expanded={open.has('pagos')}><span className="ic">💸</span><span className="body"><strong>Pagos entre ustedes</strong><span className="muted xs"> · {pays.length}</span></span><strong>{fmt(pays.reduce((a, x) => a + Number(x.amount), 0))}</strong><span className="muted">{open.has('pagos') ? '▾' : '▸'}</span></button>}
        {view === 'hogar' && open.has('pagos') && pays.map(x => (
          <div className="tx" key={x.id}>
            <div className="ic">💸</div>
            <div className="body"><div>Pago entre ustedes{x.note ? `: ${x.note}` : ''}</div><div className="muted xs">{x.date} · {name(x.from_user)} → {name(x.to_user)} · cruza cuentas, no es gasto</div></div>
            <div className="center"><strong>{fmt(x.amount)}</strong></div>
          </div>
        ))}
      </div>
    </>
  )
}
