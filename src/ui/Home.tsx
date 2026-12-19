import type { Snapshot } from '../lib/types'
import { basicForPeriod, budgetLevel, budgetRows, fmt, payDatesIn, pct, summarize, todayStr, trend, upcoming } from '../lib/finance'
import { BudgetBar, TrendChart } from './Charts'
import { PeriodNav, currentPeriod } from './Period'

export function Home({ snap, anchor, setAnchor, go }: { snap: Snapshot; anchor: string; setAnchor: (k: string) => void; go?: (tab: string) => void }) {
  const hist = snap.household.cycle_history ?? []
  const p = currentPeriod(hist, anchor)
  const s = summarize(p, snap.members, snap.incomeBases, snap.transactions, snap.investmentExpenses, snap.investments, snap.investmentUnits)
  const name = (id: string) => snap.members.find(m => m.user_id === id)?.display_name ?? '—'
  const [a, b] = s.members
  const budgets = budgetRows(s.byCategory, snap.categories)
  const over = budgets.filter(r => budgetLevel(r.ratio) === 'over'), near = budgets.filter(r => budgetLevel(r.ratio) === 'near')
  const tasks = upcoming(snap.investmentExpenses, todayStr(), 7)
  const invName = (id: string) => snap.investments.find(i => i.id === id)?.name ?? ''
  const tr = trend(hist, p, snap.transactions, 6)
  const spent = s.byCategory.reduce((x, c) => x + c.total, 0)
  const saveRate = s.totalIncome > 0 ? (s.totalIncome - spent) / s.totalIncome : null
  return (
    <>
      <PeriodNav period={p} history={hist} set={setAnchor} />
      {over.map(r => <div className="alert over" key={r.cat.id}>🔴 <span><strong>{r.cat.name}</strong>: se pasaron {fmt(r.spent - r.budget)} del presupuesto ({fmt(r.budget)}).</span></div>)}
      {near.map(r => <div className="alert near" key={r.cat.id}>⚠️ <span><strong>{r.cat.name}</strong>: van en {pct(r.ratio!)} del presupuesto. Quedan {fmt(r.budget - r.spent)}.</span></div>)}
      {tasks.map(({ e, days }) => <div className="alert task" key={e.id} onClick={() => go?.('inversiones')} style={{ cursor: 'pointer' }}>📅 <span><strong>{e.concept}</strong> · {invName(e.investment_id)} · {days < 0 ? `vencida hace ${-days} días` : days === 0 ? 'es hoy' : `en ${days} días`}</span></div>)}
      <div className="card">
        <div className="muted">Resultado del periodo (ambos)</div>
        <div className={'big ' + (s.totalBalance >= 0 ? 'pos' : 'neg')}>{s.totalBalance >= 0 ? 'Sobran ' : 'Faltan '}{fmt(Math.abs(s.totalBalance))}</div>
        <div className="grid2" style={{ marginTop: 10 }}>
          <div className="tile teal"><div className="lbl">Ingresos</div><div className="val">{fmt(s.totalIncome)}</div></div>
          <div className="tile coral"><div className="lbl">Gastos del hogar</div><div className="val">{fmt(s.hogarTotal)}</div></div>
        </div>
        {saveRate != null && <div className="row" style={{ marginTop: 6 }}><span className="muted">Tasa de ahorro (ingresos − gastos)</span><strong className={saveRate >= 0 ? 'pos' : 'neg'}>{pct(saveRate)}</strong></div>}
      </div>
      {tr.some(x => x.income || x.expense) && <div className="card"><h2>Últimos 6 meses</h2><TrendChart data={tr} /></div>}
      {a && b && (
        <div className="card">
          <h2>Reparto del hogar</h2>
          <div className="row"><span>{a.name} {pct(a.share)}</span><span>{pct(b.share)} {b.name}</span></div>
          <div className="bar" aria-label="reparto"><span style={{ width: `${a.share * 100}%` }} /></div>
          {(() => { const missing = snap.members.filter(m => !basicForPeriod(snap.incomeBases, m.user_id, p)); return missing.length
            ? <div className="alert near" style={{ marginTop: 8 }}>⚠️ <span>Falta el ingreso básico de <strong>{missing.map(m => m.display_name).join(' y ')}</strong>, por eso el reparto está 50/50. Cada uno lo registra en <button className="linkbtn" onClick={() => go?.('ajustes')}>Ajustes → Mi ingreso básico</button>.</span></div>
            : <p className="muted">Proporcional al ingreso básico de cada uno: {snap.members.map(m => `${m.display_name} ${fmt(basicForPeriod(snap.incomeBases, m.user_id, p))}`).join(' · ')}.</p> })()}
          <div className="row"><span>{a.name} pagó</span><strong>{fmt(a.hogarPaid)} <span className="muted">de {fmt(a.hogarDue)}</span></strong></div>
          <div className="row"><span>{b.name} pagó</span><strong>{fmt(b.hogarPaid)} <span className="muted">de {fmt(b.hogarDue)}</span></strong></div>
          {s.transfer
            ? <div className="ok">💸 <strong>{name(s.transfer.from)}</strong> le debe <strong>{fmt(s.transfer.amount)}</strong> a <strong>{name(s.transfer.to)}</strong> para quedar a mano.</div>
            : <div className="ok">✅ Están a mano en los gastos del hogar.</div>}
        </div>
      )}
      {budgets.length > 0 && (
        <div className="card">
          <div className="row" style={{ padding: 0 }}><h2 style={{ margin: 0 }}>Gastos y presupuesto</h2>{go && <button className="linkbtn xs" onClick={() => go('ajustes')}>Fijar presupuestos</button>}</div>
          {budgets.slice(0, 10).map(r => {
            const lv = budgetLevel(r.ratio)
            return <div key={r.cat.id} style={{ padding: '8px 0', borderTop: '1px dashed var(--line)' }}>
              <div className="row" style={{ padding: 0 }}><span>{r.cat.icon} {r.cat.name}</span><strong>{fmt(r.spent)}{r.budget ? <span className="muted"> / {fmt(r.budget)}</span> : null}</strong></div>
              {r.budget > 0 && <><BudgetBar spent={r.spent} budget={r.budget} />
                <div className="xs" style={{ marginTop: 2, color: lv === 'over' ? 'var(--red)' : 'var(--muted)' }}>{lv === 'over' ? `🔴 Excedido por ${fmt(r.spent - r.budget)}` : lv === 'near' ? `⚠️ Quedan ${fmt(r.budget - r.spent)}` : `✓ Quedan ${fmt(r.budget - r.spent)}`}</div></>}
            </div>
          })}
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
    </>
  )
}
