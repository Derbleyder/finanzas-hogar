import { useState } from 'react'
import type { Snapshot } from '../lib/types'
import type { Repo } from '../lib/repo'
import { parseMoney } from '../lib/ocrParse'
import type { MemberSummary, Period } from '../lib/finance'
import { prevPeriod, spendingBreakdown } from '../lib/finance'
import { basicForPeriod, budgetLevel, budgetRows, fmt, payDatesIn, pct, summarize, todayStr, trend, upcoming } from '../lib/finance'
import { BudgetBar, SpendingChart, TrendChart } from './Charts'
import { PeriodNav, currentPeriod } from './Period'

export function Home({ snap, anchor, setAnchor, go, repo, userId, onChange }: { snap: Snapshot; anchor: string; setAnchor: (k: string) => void; go?: (tab: string, view?: string) => void; repo?: Repo; userId?: string; onChange?: () => void }) {
  const hist = snap.household.cycle_history ?? []
  const p = currentPeriod(hist, anchor)
  const s = summarize(p, snap.members, snap.incomeBases, snap.transactions, snap.investmentExpenses, snap.investments, snap.investmentUnits, snap.settlements ?? [])
  const name = (id: string) => snap.members.find(m => m.user_id === id)?.display_name ?? '—'
  const [a, b] = s.members
  const pp = prevPeriod(hist, p)
  const spend = spendingBreakdown(snap.transactions, p, pp, 'hogar')
  // El presupuesto es de los dos (cuenta todo); las categorías sin presupuesto solo muestran lo gastado en familia
  const budgets = budgetRows(s.byCategory.map(c => Number(snap.categories.find(x => x.id === c.category_id)?.monthly_budget) > 0 ? c
    : { ...c, total: spend.find(r => r.category_id === c.category_id)?.total ?? 0 }), snap.categories)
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
        <div className="muted">Resultado del hogar (ingresos de nómina − gastos del hogar)</div>
        {(() => { const r = s.hogarIncome - s.hogarTotal; return <div className={'big ' + (r >= 0 ? 'pos' : 'neg')}>{r >= 0 ? 'Sobran ' : 'Faltan '}{fmt(Math.abs(r))}</div> })()}
        <div className="grid2" style={{ marginTop: 10 }}>
          <div className="tile teal"><div className="lbl">Ingresos del hogar (nómina)</div><div className="val">{fmt(s.hogarIncome)}</div></div>
          <div className="tile coral"><div className="lbl">Gastos del hogar</div><div className="val">{fmt(s.hogarTotal)}</div></div>
        </div>
        {s.totalIncome > s.hogarIncome && <div className="row" style={{ marginTop: 6 }}><span className="muted">Otros ingresos personales (extras, primas…)</span><strong>{fmt(s.totalIncome - s.hogarIncome)}</strong></div>}
        {saveRate != null && <div className="row" style={{ marginTop: 6 }}><span className="muted">Tasa de ahorro (ingresos − gastos)</span><strong className={saveRate >= 0 ? 'pos' : 'neg'}>{pct(saveRate)}</strong></div>}
      </div>
      <div className="card"><h2>¿En qué gastamos en familia?</h2>
        <SpendingChart rows={spend} cats={snap.categories} prevLabel={pp.label} />
        {go && <div style={{ borderTop: '1px dashed var(--line)', marginTop: 8, paddingTop: 10 }}>
          <div className="muted xs" style={{ marginBottom: 6 }}>Gastos personales, aparte:</div>
          <div className="chips" style={{ marginBottom: 0 }}>{[...snap.members].sort((a, b) => (a.user_id === userId ? -1 : b.user_id === userId ? 1 : 0)).map(m =>
            <button key={m.user_id} type="button" onClick={() => go('movimientos', m.user_id)}>👤 {m.display_name} ›</button>)}</div>
        </div>}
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
          {[a, b].map(m => { const sent = (snap.settlements ?? []).filter(x => x.from_user === m.user_id && x.date >= p.start && x.date <= p.end).reduce((t, x) => t + Number(x.amount), 0)
            return <div className="row" key={m.user_id}><span>{m.name} pagó{sent ? <span className="muted xs"> (+ le pagó {fmt(sent)} a su pareja)</span> : null}</span><strong>{fmt(m.hogarPaid + sent)} <span className="muted">de {fmt(m.hogarDue)}</span></strong></div> })}
          {s.transfer
            ? <div className="ok">💸 <strong>{name(s.transfer.from)}</strong> le debe <strong>{fmt(s.transfer.amount)}</strong> a <strong>{name(s.transfer.to)}</strong> para quedar a mano.</div>
            : <div className="ok">✅ Están a mano en los gastos del hogar.</div>}
          {repo && userId && <Payments snap={snap} repo={repo} userId={userId} period={p} transfer={s.transfer} name={name} onChange={onChange} />}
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
    </>
  )
}

/** Pagos entre ustedes para cruzar cuentas (no son gastos: solo saldan la deuda del hogar). */
function Payments({ snap, repo, userId, period, transfer, name, onChange }: { snap: Snapshot; repo: Repo; userId: string; period: { start: string; end: string }; transfer: { from: string; to: string; amount: number } | null; name: (id: string) => string; onChange?: () => void }) {
  const [open, setOpen] = useState(false); const [amt, setAmt] = useState(''); const [date, setDate] = useState(todayStr()); const [note, setNote] = useState(''); const [err, setErr] = useState('')
  const pays = (snap.settlements ?? []).filter(x => x.date >= period.start && x.date <= period.end)
  const canPay = transfer && (transfer.from === userId || transfer.to === userId)
  async function save(e: React.FormEvent) {
    e.preventDefault(); setErr('')
    const n = parseMoney(amt); if (!n || !transfer) return setErr('Escribe el valor')
    try { await repo.insert('settlements', { from_user: transfer.from, to_user: transfer.to, amount: n, date, note: note.trim() || null }); setOpen(false); setNote(''); onChange?.() }
    catch (e) { const m = (e as Error).message; setErr(/settlements/.test(m) ? 'Falta correr el script 005 en Supabase' : m) }
  }
  return <>
    {canPay && !open && <button className="btn secondary block" style={{ marginTop: 10 }} onClick={() => { setAmt(String(Math.round(transfer!.amount))); setOpen(true) }}>
      {transfer!.from === userId ? `💸 Registrar que le pagué a ${name(transfer!.to)}` : `💸 Registrar que ${name(transfer!.from)} me pagó`}</button>}
    {open && <form onSubmit={save} style={{ marginTop: 10 }}>
      <div className="muted xs">Pago de <strong>{name(transfer!.from)}</strong> a <strong>{name(transfer!.to)}</strong>. No se suma como gasto: solo cruza la cuenta.</div>
      <div className="grid2" style={{ marginTop: 6, gridTemplateColumns: 'repeat(2, minmax(0, 1fr))' }}><input inputMode="decimal" value={amt} onChange={e => setAmt(e.target.value)} placeholder="Valor" /><input type="date" value={date} onChange={e => setDate(e.target.value)} /></div>
      <input style={{ marginTop: 6 }} maxLength={120} value={note} onChange={e => setNote(e.target.value)} placeholder="Nota (ej: mi parte del arriendo)" />
      <div className="grid2" style={{ marginTop: 6 }}><button type="button" className="btn secondary" onClick={() => setOpen(false)}>Cancelar</button><button className="btn">Guardar pago</button></div>
    </form>}
    {err && <div className="err">{err}</div>}
    {pays.length > 0 && <div style={{ marginTop: 10 }}><div className="muted xs">Pagos entre ustedes este periodo</div>
      {pays.map(x => <div className="row" key={x.id}><span className="xs">{x.date} · {name(x.from_user)} → {name(x.to_user)}{x.note ? ` · ${x.note}` : ''}</span><span><strong>{fmt(x.amount)}</strong>{x.created_by === userId && <> <button className="linkbtn xs" onClick={async () => { await repo.remove('settlements', x.id); onChange?.() }}>quitar</button></>}</span></div>)}</div>}
  </>
}

/** Resumen de una persona: ingresos − gastos personales − su parte del hogar − inversiones = disponible */
export function MemberCard({ m, snap, p, title }: { m: MemberSummary; snap: Snapshot; p: Period; title?: string }) {
  const mem = snap.members.find(x => x.user_id === m.user_id)
  const d = mem ? payDatesIn(mem, p) : []
  return (
    <div className="card">
      <h2>{title ?? m.name}</h2>
      <div className="row"><span>Ingresos{m.incomePersonal > 0 ? <span className="muted xs"> (nómina {fmt(m.incomeHogar)} + extras {fmt(m.incomePersonal)})</span> : null}</span><strong className="pos">{fmt(m.income)}</strong></div>
      <div className="row"><span>Gastos personales</span><strong className={m.personal ? "neg" : ""}>{m.personal ? "−" : ""}{fmt(m.personal)}</strong></div>
      <div className="row"><span>Gastos hogar <span className="muted xs">(su parte {pct(m.share)}{m.hogarPaid ? ` · pagó ${fmt(m.hogarPaid)}` : ''})</span></span><strong className={m.hogarDue ? "neg" : ""}>{m.hogarDue ? "−" : ""}{fmt(m.hogarDue)}</strong></div>
      <div className="row"><span>Gastos inversiones</span><strong className={m.investments > 0 ? "neg" : m.investments < 0 ? "pos" : ""}>{m.investments < 0 ? "+" : m.investments > 0 ? "−" : ""}{fmt(Math.abs(m.investments))}</strong></div>
      <div className="row" style={{ borderTop: '2px solid var(--line)', marginTop: 4 }}><span><strong>Disponible</strong></span><strong className={m.balance >= 0 ? 'pos' : 'neg'}>{m.balance < 0 ? '−' : ''}{fmt(Math.abs(m.balance))}</strong></div>
      {d.length > 0 && mem && <div className="muted">Pago {mem.pay_frequency}: {d.join(', ')}</div>}
    </div>
  )
}
