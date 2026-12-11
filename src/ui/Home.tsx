import type { Snapshot } from '../lib/types'
import { fmt, payDatesIn, pct, summarize } from '../lib/finance'
import { PeriodNav, currentPeriod } from './Period'

export function Home({ snap, anchor, setAnchor }: { snap: Snapshot; anchor: string; setAnchor: (k: string) => void }) {
  const hist = snap.household.cycle_history ?? []
  const p = currentPeriod(hist, anchor)
  const s = summarize(p, snap.members, snap.incomeBases, snap.transactions, snap.investmentExpenses, snap.investments, snap.investmentUnits)
  const name = (id: string) => snap.members.find(m => m.user_id === id)?.display_name ?? '—'
  const cat = (id: string | null) => snap.categories.find(c => c.id === id)
  const [a, b] = s.members
  return (
    <>
      <PeriodNav period={p} history={hist} set={setAnchor} />
      <div className="card">
        <div className="muted">Resultado del periodo (ambos)</div>
        <div className={'big ' + (s.totalBalance >= 0 ? 'pos' : 'neg')}>{s.totalBalance >= 0 ? 'Sobran ' : 'Faltan '}{fmt(Math.abs(s.totalBalance))}</div>
        <div className="grid2" style={{ marginTop: 10 }}>
          <div className="tile teal"><div className="lbl">Ingresos</div><div className="val">{fmt(s.totalIncome)}</div></div>
          <div className="tile coral"><div className="lbl">Gastos del hogar</div><div className="val">{fmt(s.hogarTotal)}</div></div>
        </div>
      </div>
      {a && b && (
        <div className="card">
          <h2>Reparto del hogar</h2>
          <div className="row"><span>{a.name} {pct(a.share)}</span><span>{pct(b.share)} {b.name}</span></div>
          <div className="bar" aria-label="reparto"><span style={{ width: `${a.share * 100}%` }} /></div>
          <p className="muted">Según el ingreso básico de cada uno vigente al inicio del periodo.</p>
          <div className="row"><span>{a.name} pagó</span><strong>{fmt(a.hogarPaid)} <span className="muted">de {fmt(a.hogarDue)}</span></strong></div>
          <div className="row"><span>{b.name} pagó</span><strong>{fmt(b.hogarPaid)} <span className="muted">de {fmt(b.hogarDue)}</span></strong></div>
          {s.transfer
            ? <div className="ok">💸 <strong>{name(s.transfer.from)}</strong> le debe <strong>{fmt(s.transfer.amount)}</strong> a <strong>{name(s.transfer.to)}</strong> para quedar a mano.</div>
            : <div className="ok">✅ Están a mano en los gastos del hogar.</div>}
        </div>
      )}
      {s.members.map(m => (
        <div className="card" key={m.user_id}>
          <h2>{m.name}</h2>
          <div className="row"><span>Ingresos</span><strong className="pos">{fmt(m.income)}</strong></div>
          <div className="row"><span>Su parte del hogar ({pct(m.share)})</span><strong>−{fmt(m.hogarDue)}</strong></div>
          <div className="row"><span>Gastos personales</span><strong>−{fmt(m.personal)}</strong></div>
          {m.investments !== 0 && <div className="row"><span>Inversiones (compras y gastos − ventas)</span><strong>{m.investments > 0 ? '−' : '+'}{fmt(Math.abs(m.investments))}</strong></div>}
          <div className="row"><span>{m.balance >= 0 ? 'Le sobra' : 'Le falta'}</span><strong className={m.balance >= 0 ? 'pos' : 'neg'}>{fmt(Math.abs(m.balance))}</strong></div>
          {(() => { const mem = snap.members.find(x => x.user_id === m.user_id)!; const d = payDatesIn(mem, p); return d.length ? <div className="muted">Pago {mem.pay_frequency}: {d.join(', ')}</div> : null })()}
        </div>
      ))}
      {s.byCategory.length > 0 && (
        <div className="card">
          <h2>Gastos por categoría</h2>
          {s.byCategory.slice(0, 8).map(c => <div className="row" key={String(c.category_id)}><span>{cat(c.category_id)?.icon ?? '•'} {cat(c.category_id)?.name ?? 'Sin categoría'}</span><strong>{fmt(c.total)}</strong></div>)}
        </div>
      )}
    </>
  )
}
