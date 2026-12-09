import { useState } from 'react'
import type { Repo } from '../lib/repo'
import type { Investment, InvType, Snapshot } from '../lib/types'
import { fmt, investmentStats, pct, todayStr } from '../lib/finance'
import { parseMoney } from '../lib/ocrParse'

const TYPES: Record<InvType, { label: string; icon: string; fields: [string, string][] }> = {
  vehiculo: { label: 'Vehículo', icon: '🚗', fields: [['marca', 'Marca'], ['modelo', 'Modelo'], ['anio', 'Año'], ['placa', 'Placa']] },
  ganado: { label: 'Ganado', icon: '🐄', fields: [['cabezas', 'Número de cabezas'], ['raza', 'Raza / tipo'], ['finca', 'Finca / ubicación'], ['peso', 'Peso total (kg)']] },
  cdt: { label: 'CDT', icon: '🏦', fields: [['entidad', 'Entidad'], ['tasa', 'Tasa EA (%)'], ['plazo', 'Plazo (días)']] },
  acciones: { label: 'Acciones / fondos', icon: '📊', fields: [['plataforma', 'Plataforma'], ['activo', 'Activo']] },
  inmueble: { label: 'Inmueble', icon: '🏘️', fields: [['direccion', 'Dirección'], ['tipo', 'Tipo']] },
  otro: { label: 'Otro', icon: '💼', fields: [['detalle', 'Detalle']] },
}

export function Investments({ snap, repo, userId, onChange }: { snap: Snapshot; repo: Repo; userId: string; onChange: () => void }) {
  const [show, setShow] = useState<'activa' | 'vendida'>('activa')
  const [creating, setCreating] = useState(false)
  const [open, setOpen] = useState<string | null>(null)
  const today = todayStr()
  const list = snap.investments.filter(i => i.status === show)
  const active = snap.investments.filter(i => i.status === 'activa')
  const capital = active.reduce((a, i) => a + investmentStats(i, snap.investmentExpenses, today).totalCost, 0)
  const sold = snap.investments.filter(i => i.status === 'vendida').map(i => investmentStats(i, snap.investmentExpenses, today))
  const profit = sold.reduce((a, s) => a + (s.profit ?? 0), 0)
  const name = (id: string) => snap.members.find(m => m.user_id === id)?.display_name ?? '—'
  return (
    <>
      <div className="grid2" style={{ marginBottom: 12 }}>
        <div className="tile teal"><div className="lbl">Capital invertido activo</div><div className="val">{fmt(capital)}</div></div>
        <div className="tile sun"><div className="lbl">Ganancia neta vendidas</div><div className={'val ' + (profit >= 0 ? 'pos' : 'neg')}>{fmt(profit)}</div></div>
      </div>
      <div className="seg" style={{ marginBottom: 12 }}>
        <button className={show === 'activa' ? 'on' : ''} onClick={() => setShow('activa')}>Activas ({active.length})</button>
        <button className={show === 'vendida' ? 'on' : ''} onClick={() => setShow('vendida')}>Vendidas ({snap.investments.length - active.length})</button>
      </div>
      <button className="btn block" style={{ marginTop: 0, marginBottom: 12 }} onClick={() => setCreating(true)}>➕ Nueva inversión</button>
      {list.length === 0 && <p className="muted center">Sin inversiones aquí.</p>}
      {list.map(i => {
        const s = investmentStats(i, snap.investmentExpenses, today)
        return (
          <div className="card" key={i.id}>
            <div className="row" style={{ cursor: 'pointer' }} onClick={() => setOpen(open === i.id ? null : i.id)}>
              <div><strong>{TYPES[i.type].icon} {i.name}</strong><div className="muted xs">{TYPES[i.type].label} · de {name(i.owner_id)} · {s.days} días{i.status === 'activa' ? ' en inventario' : ''}</div></div>
              <div className="muted xs">{open === i.id ? '▴' : '▾'}</div>
            </div>
            <div className="grid2" style={{ gridTemplateColumns: '1fr 1fr 1fr', marginTop: 8 }}>
              <div className="tile sun"><div className="lbl">Compra</div><div className="val" style={{ fontSize: 15 }}>{fmt(i.purchase_cost)}</div></div>
              <div className="tile coral"><div className="lbl">Gastos adic. ({snap.investmentExpenses.filter(e => e.investment_id === i.id).length})</div><div className="val" style={{ fontSize: 15 }}>{fmt(s.expenses)}</div></div>
              <div className="tile teal"><div className="lbl">Costo total</div><div className="val" style={{ fontSize: 15 }}>{fmt(s.totalCost)}</div></div>
            </div>
            {open !== i.id && <div className="muted xs center" style={{ marginTop: 6 }}>Toca para ver gastos ▾</div>}
            {i.status === 'vendida' && s.profit != null && (
              <div className="row"><span>Venta {fmt(i.sale_price!)}</span><strong className={s.profit >= 0 ? 'pos' : 'neg'}>{s.profit >= 0 ? 'Ganancia' : 'Pérdida'} {fmt(Math.abs(s.profit))} ({pct(s.roi ?? 0)}){s.monthlyRoi != null ? ` · ${pct(s.monthlyRoi)}/mes` : ''}</strong></div>
            )}
            {open === i.id && <InvDetail inv={i} snap={snap} repo={repo} userId={userId} onChange={onChange} />}
          </div>
        )
      })}
      {creating && <InvForm snap={snap} repo={repo} userId={userId} onClose={() => setCreating(false)} onSaved={onChange} />}
    </>
  )
}

function InvDetail({ inv, snap, repo, userId, onChange }: { inv: Investment; snap: Snapshot; repo: Repo; userId: string; onChange: () => void }) {
  const canManage = repo.mode === 'demo' || inv.owner_id === userId || inv.created_by === userId
  const exps = snap.investmentExpenses.filter(e => e.investment_id === inv.id)
  const [concept, setConcept] = useState(''); const [amt, setAmt] = useState(''); const [date, setDate] = useState(todayStr())
  const [selling, setSelling] = useState(false); const [price, setPrice] = useState(''); const [costs, setCosts] = useState(''); const [sdate, setSdate] = useState(todayStr())
  const [err, setErr] = useState('')
  async function addExp(e: React.FormEvent) {
    e.preventDefault(); setErr('')
    const n = parseMoney(amt); if (!n || !concept.trim()) return setErr('Escribe concepto y valor')
    try { await repo.insert('investment_expenses', { investment_id: inv.id, concept: concept.trim().slice(0, 120), amount: n, date }); setConcept(''); setAmt(''); onChange() } catch (e) { setErr((e as Error).message) }
  }
  async function sell(e: React.FormEvent) {
    e.preventDefault(); setErr('')
    const p = parseMoney(price); if (!p) return setErr('Escribe el precio de venta')
    try { await repo.update('investments', { id: inv.id }, { status: 'vendida', sale_price: p, sale_costs: parseMoney(costs) ?? 0, sale_date: sdate }); onChange() } catch (e) { setErr((e as Error).message) }
  }
  async function del() { if (!window.confirm(`¿Eliminar "${inv.name}" y todos sus gastos?`)) return; setErr(''); try { await repo.remove('investments', inv.id); onChange() } catch (e) { setErr((e as Error).message) } }
  return (
    <div style={{ marginTop: 8 }}>
      <div className="muted xs">Compra: {inv.purchase_date} · {fmt(inv.purchase_cost)}{Object.entries(inv.details ?? {}).filter(([, v]) => v).map(([k, v]) => ` · ${k}: ${v}`).join('')}</div>
      {inv.notes && <p className="muted xs">{inv.notes}</p>}
      <h2 style={{ marginTop: 12 }}>Gastos ({exps.length})</h2>
      {exps.map(e => <div className="row" key={e.id}><span>{e.concept}<div className="muted xs">{e.date}</div></span><span><strong>{fmt(e.amount)}</strong> {(canManage || e.created_by === userId) && <button className="linkbtn xs" onClick={async () => { setErr(''); try { await repo.remove('investment_expenses', e.id); onChange() } catch (er) { setErr((er as Error).message) } }}>quitar</button>}</span></div>)}
      <form onSubmit={addExp}>
        <div className="grid2"><input placeholder="Concepto (ej: vacuna, SOAT)" maxLength={120} value={concept} onChange={e => setConcept(e.target.value)} /><input placeholder="Valor" inputMode="decimal" value={amt} onChange={e => setAmt(e.target.value)} /></div>
        <div className="grid2" style={{ marginTop: 8 }}><input type="date" value={date} onChange={e => setDate(e.target.value)} /><button className="btn secondary">Agregar gasto</button></div>
      </form>
      {inv.status === 'activa' && canManage && (!selling
        ? <button className="btn block" onClick={() => setSelling(true)}>💰 Registrar venta</button>
        : <form onSubmit={sell}>
          <label className="f">Precio de venta</label><input inputMode="decimal" value={price} onChange={e => setPrice(e.target.value)} />
          <label className="f">Costos de venta (comisión, 4x1000, retención)</label><input inputMode="decimal" value={costs} onChange={e => setCosts(e.target.value)} />
          <label className="f">Fecha de venta</label><input type="date" value={sdate} onChange={e => setSdate(e.target.value)} />
          <button className="btn block">Confirmar venta</button>
        </form>)}
      {canManage && <button className="btn danger block" onClick={del}>Eliminar inversión</button>}
      {err && <div className="err">{err}</div>}
    </div>
  )
}

function InvForm({ snap, repo, userId, onClose, onSaved }: { snap: Snapshot; repo: Repo; userId: string; onClose: () => void; onSaved: () => void }) {
  const [type, setType] = useState<InvType>('vehiculo')
  const [name, setName] = useState(''); const [cost, setCost] = useState(''); const [date, setDate] = useState(todayStr())
  const [owner, setOwner] = useState(userId); const [notes, setNotes] = useState('')
  const [details, setDetails] = useState<Record<string, string>>({})
  const [err, setErr] = useState('')
  async function save(e: React.FormEvent) {
    e.preventDefault(); setErr('')
    const n = parseMoney(cost); if (n == null) return setErr('Escribe el costo de compra')
    try {
      await repo.insert('investments', { type, name: name.trim(), purchase_cost: n, purchase_date: date, owner_id: owner, details, notes: notes.trim() || null, status: 'activa', sale_costs: 0 })
      onSaved(); onClose()
    } catch (e) { setErr((e as Error).message) }
  }
  return (
    <div className="sheet-bg" onClick={onClose}>
      <form className="sheet" onClick={e => e.stopPropagation()} onSubmit={save}>
        <div className="row"><h3>Nueva inversión</h3><button type="button" className="linkbtn" onClick={onClose}>Cerrar</button></div>
        <label className="f">Tipo</label>
        <select value={type} onChange={e => { setType(e.target.value as InvType); setDetails({}) }}>{Object.entries(TYPES).map(([k, t]) => <option key={k} value={k}>{t.icon} {t.label}</option>)}</select>
        <label className="f">Nombre</label><input required maxLength={80} value={name} onChange={e => setName(e.target.value)} placeholder={type === 'ganado' ? 'Ej: Lote novillas diciembre' : 'Ej: Kia Stonic 2022'} />
        {TYPES[type].fields.map(([k, l]) => <div key={k}><label className="f">{l}</label><input maxLength={60} value={details[k] ?? ''} onChange={e => setDetails({ ...details, [k]: e.target.value })} /></div>)}
        <label className="f">Costo de compra</label><input required inputMode="decimal" value={cost} onChange={e => setCost(e.target.value)} />
        <label className="f">Fecha de compra</label><input type="date" required value={date} onChange={e => setDate(e.target.value)} />
        <label className="f">¿De quién es?</label><select value={owner} onChange={e => setOwner(e.target.value)}>{snap.members.map(m => <option key={m.user_id} value={m.user_id}>{m.display_name}</option>)}</select>
        <label className="f">Notas</label><textarea maxLength={1000} rows={2} value={notes} onChange={e => setNotes(e.target.value)} />
        <button className="btn block">Guardar inversión</button>
        {err && <div className="err">{err}</div>}
      </form>
    </div>
  )
}
