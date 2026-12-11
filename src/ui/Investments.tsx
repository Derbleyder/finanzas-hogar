import { useState } from 'react'
import type { Repo } from '../lib/repo'
import type { Investment, InvestmentUnit, InvType, Snapshot } from '../lib/types'
import { fmt, investmentStats, offspringOf, pct, todayStr, unitCosts, unitSales, upcoming, weightStats } from '../lib/finance'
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
      {(() => { const up = upcoming(snap.investmentExpenses, today, 45); if (!up.length) return null
        const label = (id: string) => snap.investments.find(i => i.id === id)?.name ?? ''
        const who = (id: string) => { const ls = snap.expenseUnits.filter(l => l.expense_id === id).map(l => snap.investmentUnits.find(u => u.id === l.unit_id)?.label).filter(Boolean); return ls.length ? ` → ${ls.slice(0, 3).join(', ')}${ls.length > 3 ? ` y ${ls.length - 3} más` : ''}` : '' }
        return <div className="card"><h2>📅 Próximas aplicaciones</h2>
          {up.map(({ e, days }) => <div className="row" key={e.id}><span>{e.concept}<div className="muted xs">{label(e.investment_id)}{who(e.id)} · {e.next_due}</div></span>
            <span style={{ textAlign: 'right' }}><strong className={days < 0 ? 'neg' : ''} style={{ fontSize: 13 }}>{days < 0 ? `⏰ vencida ${-days}d` : days === 0 ? 'hoy' : `en ${days}d`}</strong><br /><button className="linkbtn xs" onClick={async () => { await repo.markNextDone(e.id, true); onChange() }}>marcar hecho</button></span></div>)}
        </div> })()}
      <button className="btn block" style={{ marginTop: 0, marginBottom: 12 }} onClick={() => setCreating(true)}>➕ Nueva inversión</button>
      {list.length === 0 && <p className="muted center">Sin inversiones aquí.</p>}
      {list.map(i => {
        const s = investmentStats(i, snap.investmentExpenses, today, unitSales(i, snap.investmentUnits))
        const nUnits = snap.investmentUnits.filter(u => u.investment_id === i.id && u.status === 'activa').length
        return (
          <div className="card" key={i.id}>
            <div className="row" style={{ cursor: 'pointer' }} onClick={() => setOpen(open === i.id ? null : i.id)}>
              <div><strong>{TYPES[i.type].icon} {i.name}</strong><div className="muted xs">{TYPES[i.type].label} · de {name(i.owner_id)} · {s.days} días{i.status === 'activa' ? ' en inventario' : ''}{nUnits > 1 ? ` · ${nUnits} ${i.type === 'ganado' ? 'animales' : 'unidades'}` : ''}{(() => { const c = snap.investmentUnits.find(u => u.investment_id === i.id && u.mother_id); const mo = c && snap.investmentUnits.filter(u => u.investment_id === i.id).length === 1 ? motherOf(c, snap) : null; return mo ? <> · 🍼 cría de <strong>{mo.text}</strong></> : null })()}</div></div>
              <div className="muted xs">{open === i.id ? '▴' : '▾'}</div>
            </div>
            <div className="grid2" style={{ gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 6, marginTop: 8 }}>
              <div className="tile sun" style={{ padding: 9 }}><div className="lbl">{i.details?.origen === 'cría' ? 'Parto' : 'Compra'}</div><div className="val" style={{ fontSize: 13.5, whiteSpace: 'nowrap', letterSpacing: -0.2 }}>{fmt(i.purchase_cost)}</div></div>
              <div className="tile coral" style={{ padding: 9 }}><div className="lbl">Gastos adic. ({snap.investmentExpenses.filter(e => e.investment_id === i.id).length})</div><div className="val" style={{ fontSize: 13.5, whiteSpace: 'nowrap', letterSpacing: -0.2 }}>{fmt(s.expenses)}</div></div>
              <div className="tile teal" style={{ padding: 9 }}><div className="lbl">Costo total</div><div className="val" style={{ fontSize: 13.5, whiteSpace: 'nowrap', letterSpacing: -0.2 }}>{fmt(s.totalCost)}</div></div>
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

/** Ganancia de un animal vendido (venta individual, o su inversión vendida si es una cría registrada aparte). null si sigue en pie. */
function animalResult(k: InvestmentUnit, snap: Snapshot): number | null {
  const kInv = snap.investments.find(i => i.id === k.investment_id); if (!kInv) return null
  const cost = unitCosts(kInv, snap.investmentUnits, snap.investmentExpenses, snap.expenseUnits)[k.id]?.cost ?? 0
  if (k.status === 'vendida') return Number(k.sale_price ?? 0) - cost
  if (kInv.status === 'vendida' && snap.investmentUnits.filter(u => u.investment_id === kInv.id).length === 1)
    return investmentStats(kInv, snap.investmentExpenses, kInv.sale_date ?? todayStr()).profit
  return null
}
const motherOf = (u: InvestmentUnit, snap: Snapshot) => {
  const m = snap.investmentUnits.find(x => x.id === u.mother_id); if (!m) return null
  const mi = snap.investments.find(i => i.id === m.investment_id)
  return { m, text: m.investment_id === u.investment_id || !mi ? m.label : (mi.name === m.label ? m.label : `${m.label} (${mi.name})`) }
}

function InvDetail({ inv, snap, repo, userId, onChange }: { inv: Investment; snap: Snapshot; repo: Repo; userId: string; onChange: () => void }) {
  const canManage = repo.mode === 'demo' || inv.owner_id === userId || inv.created_by === userId
  const exps = snap.investmentExpenses.filter(e => e.investment_id === inv.id)
  const units = snap.investmentUnits.filter(u => u.investment_id === inv.id)
  const activeUnits = units.filter(u => u.status === 'activa')
  const links = snap.expenseUnits
  const unitsOf = (expId: string) => links.filter(l => l.expense_id === expId).map(l => units.find(u => u.id === l.unit_id)?.label).filter(Boolean) as string[]
  const costs = unitCosts(inv, snap.investmentUnits, snap.investmentExpenses, links)
  const animal = inv.type === 'ganado' ? 'animal' : 'unidad'
  const [concept, setConcept] = useState(''); const [amt, setAmt] = useState(''); const [date, setDate] = useState(todayStr())
  const [sel, setSel] = useState<string[]>([])
  const [selling, setSelling] = useState(false); const [price, setPrice] = useState(''); const [costs2, setCosts] = useState(''); const [sdate, setSdate] = useState(todayStr())
  const [err, setErr] = useState('')
  const [newUnit, setNewUnit] = useState(''); const [bulk, setBulk] = useState('')
  const [openUnit, setOpenUnit] = useState<string | null>(null)
  const [uPrice, setUPrice] = useState(''); const [uDate, setUDate] = useState(todayStr())
  const [next, setNext] = useState(''); const [kg, setKg] = useState(''); const [kgDate, setKgDate] = useState(todayStr())
  const toggle = (id: string) => setSel(sel.includes(id) ? sel.filter(x => x !== id) : [...sel, id])
  async function addExp(e: React.FormEvent) {
    e.preventDefault(); setErr('')
    const n = amt.trim() === '' || amt.trim() === '0' ? 0 : parseMoney(amt)
    if (n == null || !concept.trim()) return setErr('Escribe concepto y valor (0 si es solo seguimiento)')
    try { await repo.addInvestmentExpense(inv.id, date, concept.trim().slice(0, 120), n, sel, next || null); setConcept(''); setAmt(''); setSel([]); setNext(''); onChange() } catch (e) { setErr((e as Error).message) }
  }
  async function addUnits(e: React.FormEvent) {
    e.preventDefault(); setErr('')
    try {
      const count = Number(bulk)
      if (bulk && count > 0) {
        if (count > 200) return setErr('Máximo 200 de una vez')
        const start = units.length + 1
        for (let k = 0; k < count; k++) await repo.insert('investment_units', { investment_id: inv.id, label: `${newUnit.trim() || (inv.type === 'ganado' ? 'Vaca' : 'Unidad')} ${start + k}`, status: 'activa' })
      } else if (newUnit.trim()) await repo.insert('investment_units', { investment_id: inv.id, label: newUnit.trim().slice(0, 60), status: 'activa' })
      else return setErr(`Escribe el nombre o número de arete`)
      setNewUnit(''); setBulk(''); onChange()
    } catch (e) { setErr((e as Error).message) }
  }
  async function sellUnit(id: string) {
    setErr(''); const p = parseMoney(uPrice); if (!p) return setErr('Escribe el precio de venta')
    try { await repo.update('investment_units', { id }, { status: 'vendida', sale_price: p, sale_date: uDate }); setUPrice(''); setOpenUnit(null); onChange() } catch (e) { setErr((e as Error).message) }
  }
  async function addWeight(unitId: string) {
    setErr(''); const n = parseMoney(kg); if (!n || n >= 5000) return setErr('Escribe el peso en kg')
    try { await repo.insert('unit_weights', { unit_id: unitId, date: kgDate, kg: n }); setKg(''); onChange() } catch (e) { setErr((e as Error).message.includes('unit_weights') ? 'Falta correr el script 004 en Supabase' : (e as Error).message) }
  }
  async function unitStatus(id: string, status: 'baja' | 'activa') { setErr(''); try { await repo.update('investment_units', { id }, { status, sale_price: null, sale_date: null }); onChange() } catch (e) { setErr((e as Error).message) } }
  async function sell(e: React.FormEvent) {
    e.preventDefault(); setErr('')
    const p = parseMoney(price); if (!p) return setErr('Escribe el precio de venta')
    try { await repo.update('investments', { id: inv.id }, { status: 'vendida', sale_price: p, sale_costs: parseMoney(costs2) ?? 0, sale_date: sdate }); onChange() } catch (e) { setErr((e as Error).message) }
  }
  async function del() { if (!window.confirm(`¿Eliminar "${inv.name}" y todos sus gastos?`)) return; setErr(''); try { await repo.remove('investments', inv.id); onChange() } catch (e) { setErr((e as Error).message) } }
  return (
    <div style={{ marginTop: 8 }}>
      <div className="muted xs">{inv.details?.origen === 'cría' ? 'Nació' : 'Compra'}: {inv.purchase_date} · {fmt(inv.purchase_cost)}{Object.entries(inv.details ?? {}).filter(([, v]) => v).map(([k, v]) => ` · ${k}: ${v}`).join('')}</div>
      {inv.notes && <p className="muted xs">{inv.notes}</p>}
      <h2 style={{ marginTop: 14 }}>{inv.type === 'ganado' ? '🐄 Animales' : '📦 Unidades'} ({activeUnits.length}{units.length > activeUnits.length ? ` de ${units.length}` : ''})</h2>
      {units.length > 0 && inv.type === 'ganado' && (() => {
        const ws = activeUnits.map(u => weightStats(u.id, snap.unitWeights ?? [])).filter(Boolean) as NonNullable<ReturnType<typeof weightStats>>[]
        const avg = ws.length ? ws.reduce((a, w) => a + w.last, 0) / ws.length : null
        const adgs = ws.map(w => w.adgTotal).filter((x): x is number => x != null)
        return <><div className="stat4">
          <div><div className="v">{activeUnits.length}</div><div className="l">en pie</div></div>
          <div><div className="v">{units.filter(u => u.status === 'vendida').length}</div><div className="l">vendidas</div></div>
          <div><div className="v">{units.filter(u => u.status === 'baja').length}</div><div className="l">bajas</div></div>
          <div><div className="v">{avg ? Math.round(avg) : '—'}</div><div className="l">kg prom.</div></div>
        </div>{adgs.length > 0 && <div className="muted xs center">Ganancia diaria promedio del lote: <strong>{Math.round(adgs.reduce((a, x) => a + x, 0) / adgs.length * 1000)} g/día</strong></div>}</>
      })()}
      {units.length === 0 && <p className="muted xs">Opcional: agrega cada {animal} para llevar su historial y venderlos por separado.</p>}
      {units.map(u => (
        <div key={u.id} style={{ borderTop: '1px dashed var(--line)', padding: '6px 0' }}>
          <div className="row" style={{ cursor: 'pointer', padding: 0 }} onClick={() => setOpenUnit(openUnit === u.id ? null : u.id)}>
            <span style={{ opacity: u.status === 'activa' ? 1 : 0.55 }}>{inv.type === 'ganado' ? '🐮' : '•'} <strong>{u.label}</strong>{u.mother_id && <span className="muted xs"> · cría de {motherOf(u, snap)?.text ?? '—'}</span>} <span className="muted xs">{u.status === 'vendida' ? `vendida ${fmt(u.sale_price ?? 0)}` : u.status === 'baja' ? 'baja' : `${costs[u.id]?.treatments.length ?? 0} registros`}</span></span>
            <span className="xs" style={{ textAlign: 'right' }}>{fmt(costs[u.id]?.cost ?? 0)} ▾{u.status === 'vendida' && (() => { const g = Number(u.sale_price ?? 0) - (costs[u.id]?.cost ?? 0); return <div style={{ color: g >= 0 ? 'var(--green)' : 'var(--red)', fontWeight: 700 }}>{g >= 0 ? 'Ganó ' : 'Perdió '}{fmt(Math.abs(g))}</div> })()}</span>
          </div>
          {openUnit === u.id && <div style={{ paddingLeft: 10 }}>
            {u.mother_id && <div className="xs">🍼 Nació {u.born_date ?? ''} · madre: {units.some(x => x.id === u.mother_id) ? <button className="linkbtn xs" onClick={() => setOpenUnit(u.mother_id!)}>{motherOf(u, snap)?.text}</button> : <strong>{motherOf(u, snap)?.text ?? '—'}</strong>}</div>}
            {(() => { const o = offspringOf(u.id, snap.investmentUnits, k => animalResult(k, snap)); if (!o.kids.length) return null
              return <div className="xs" style={{ margin: '4px 0' }}>👶 Crías: {o.direct.map((k, i) => <span key={k.id}>{i ? ', ' : ''}{k.investment_id === inv.id ? <button className="linkbtn xs" onClick={() => setOpenUnit(k.id)}>{k.label}</button> : <span>{k.label} <span className="muted">(inversión aparte)</span></span>}</span>)}{o.kids.length > o.direct.length ? ` (+${o.kids.length - o.direct.length} nietas)` : ''}
                <div className="muted xs">{o.alive} en pie · {o.soldCount} vendidas{o.soldCount ? <> · <strong className={o.profit >= 0 ? 'pos' : 'neg'}>{o.profit >= 0 ? 'ganancia' : 'pérdida'} por crías {fmt(Math.abs(o.profit))}</strong></> : ''}</div>
                {u.status === 'vendida' && <div className="xs">Resultado total con crías: <strong className={(Number(u.sale_price ?? 0) - (costs[u.id]?.cost ?? 0) + o.profit) >= 0 ? 'pos' : 'neg'}>{fmt(Number(u.sale_price ?? 0) - (costs[u.id]?.cost ?? 0) + o.profit)}</strong></div>}
              </div> })()}
            {inv.type === 'ganado' && (() => { const w = weightStats(u.id, snap.unitWeights ?? [])
              return <div style={{ margin: '4px 0 6px' }}>
                {w ? <div className="xs">⚖️ <strong>{w.last} kg</strong> ({w.lastDate}){w.adgTotal != null && <> · ganó {w.gained >= 0 ? '+' : ''}{Math.round(w.gained)} kg · <strong className={w.adgTotal >= 0 ? 'pos' : 'neg'}>{Math.round(w.adgTotal * 1000)} g/día</strong></>}{w.adgRecent != null && w.list.length > 2 && <span className="muted"> (último tramo {Math.round(w.adgRecent * 1000)} g/día)</span>}</div>
                  : <div className="muted xs">⚖️ Sin pesajes todavía.</div>}
                {u.status === 'activa' && <div style={{ display: 'flex', gap: 6, marginTop: 4 }}><input style={{ flex: '1 1 0', minWidth: 0 }} inputMode="decimal" placeholder="Peso kg" value={kg} onChange={e => setKg(e.target.value)} /><input style={{ flex: '1.3 1 0', minWidth: 0 }} type="date" value={kgDate} onChange={e => setKgDate(e.target.value)} /><button className="btn secondary" style={{ padding: '8px 10px' }} onClick={() => addWeight(u.id)}>Pesar</button></div>}
              </div> })()}
            {(costs[u.id]?.treatments ?? []).length === 0 && <div className="muted xs">Sin tratamientos propios.</div>}
            {(costs[u.id]?.treatments ?? []).map(t => <div className="row xs" key={t.id}><span>{t.date} · {t.concept}</span><span>{Number(t.amount) ? fmt(Number(t.amount) / Math.max(1, links.filter(l => l.expense_id === t.id).length)) : 'seguimiento'}</span></div>)}
            <div className="muted xs">{u.mother_id ? 'Costo: su parte de los gastos generales + sus tratamientos (nació en la finca, no tiene costo de compra).' : 'Costo: su parte de la compra y gastos generales + sus tratamientos.'}{u.status === 'vendida' && costs[u.id]?.cost ? ` Vendida en ${fmt(u.sale_price ?? 0)}: rentabilidad ${pct((Number(u.sale_price ?? 0) - costs[u.id].cost) / costs[u.id].cost)}.` : ''}</div>
            {u.status === 'activa' && canManage && <div className="grid2" style={{ marginTop: 6 }}>
              <input inputMode="decimal" placeholder="Precio de venta" value={uPrice} onChange={e => setUPrice(e.target.value)} />
              <input type="date" value={uDate} onChange={e => setUDate(e.target.value)} />
              <button className="btn secondary" onClick={() => sellUnit(u.id)}>Vender {animal}</button>
              <button className="btn danger" onClick={() => unitStatus(u.id, 'baja')}>Dar de baja</button>
            </div>}
            {u.status !== 'activa' && canManage && <button className="linkbtn xs" onClick={() => unitStatus(u.id, 'activa')}>reactivar</button>}
          </div>}
        </div>
      ))}
      {inv.status === 'activa' && <form onSubmit={addUnits} className="grid2" style={{ marginTop: 6 }}>
        <input maxLength={60} placeholder={bulk ? 'Prefijo (ej: Vaca)' : 'Nombre o arete (ej: Lucero)'} value={newUnit} onChange={e => setNewUnit(e.target.value)} />
        <input inputMode="numeric" placeholder="o cantidad (ej: 10)" value={bulk} onChange={e => setBulk(e.target.value.replace(/\D/g, ''))} />
        <button className="btn secondary" style={{ gridColumn: '1 / -1' }}>➕ Agregar {bulk ? `${bulk} ${inv.type === 'ganado' ? 'animales' : 'unidades'}` : animal}</button>
      </form>}

      <h2 style={{ marginTop: 14 }}>Gastos y seguimiento ({exps.length})</h2>
      {exps.map(e => { const who = unitsOf(e.id); return <div className="row" key={e.id}><span>{e.concept}<div className="muted xs">{e.date} · {who.length ? `→ ${who.length > 3 ? `${who.slice(0, 3).join(', ')} y ${who.length - 3} más` : who.join(', ')}` : 'todo el lote'}{e.next_due ? <> · {e.next_done ? '✓ refuerzo hecho' : `📅 próxima ${e.next_due}`}</> : null}</div></span><span><strong>{Number(e.amount) ? fmt(e.amount) : 'seguim.'}</strong> {(canManage || e.created_by === userId) && <button className="linkbtn xs" onClick={async () => { setErr(''); try { await repo.remove('investment_expenses', e.id); onChange() } catch (er) { setErr((er as Error).message) } }}>quitar</button>}</span></div> })}
      <form onSubmit={addExp}>
        <div className="grid2"><input placeholder="Concepto (ej: vitaminas, vacuna)" maxLength={120} value={concept} onChange={e => setConcept(e.target.value)} /><input placeholder="Valor total (0 = seguimiento)" inputMode="decimal" value={amt} onChange={e => setAmt(e.target.value)} /></div>
        {activeUnits.length > 0 && <div style={{ marginTop: 8 }}>
          <div className="muted xs">¿A cuáles se aplicó? {sel.length ? `${sel.length} seleccionad${inv.type === 'ganado' ? 'as' : 'os'} (el valor se reparte entre ellas)` : 'Ninguna marcada = todo el lote'}</div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 6 }}>
            <button type="button" className={'chip ' + (sel.length === activeUnits.length ? 'hogar' : 'personal')} style={{ border: 0, padding: '6px 10px', fontSize: 13 }} onClick={() => setSel(sel.length === activeUnits.length ? [] : activeUnits.map(u => u.id))}>{sel.length === activeUnits.length ? '✓ Todas' : 'Todas'}</button>
            {activeUnits.map(u => <button type="button" key={u.id} className={'chip ' + (sel.includes(u.id) ? 'hogar' : '')} style={{ border: '1px solid var(--line)', padding: '6px 10px', fontSize: 13, background: sel.includes(u.id) ? undefined : '#fff' }} onClick={() => toggle(u.id)}>{sel.includes(u.id) ? '✓ ' : ''}{u.label}</button>)}
          </div>
        </div>}
        <div className="grid2" style={{ marginTop: 8, gridTemplateColumns: 'repeat(2, minmax(0, 1fr))' }}><div><label className="f" style={{ marginTop: 0 }}>Fecha</label><input type="date" value={date} onChange={e => setDate(e.target.value)} /></div><div><label className="f" style={{ marginTop: 0 }}>Próxima (opcional)</label><input type="date" value={next} min={date} onChange={e => setNext(e.target.value)} /></div></div>
        <button className="btn secondary block" style={{ marginTop: 8 }}>Agregar</button>
      </form>
      {inv.status === 'activa' && canManage && (!selling
        ? <button className="btn block" onClick={() => setSelling(true)}>💰 Registrar venta</button>
        : <form onSubmit={sell}>
          <label className="f">Precio de venta</label><input inputMode="decimal" value={price} onChange={e => setPrice(e.target.value)} />
          <label className="f">Costos de venta (comisión, 4x1000, retención)</label><input inputMode="decimal" value={costs2} onChange={e => setCosts(e.target.value)} />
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
  const [origin, setOrigin] = useState<'compra' | 'cria'>('compra'); const [mother, setMother] = useState('')
  const isCria = type === 'ganado' && origin === 'cria'
  // Posibles madres: animales en pie de cualquier lote de ganado, o inversiones de ganado de una vaca sin ficha de animales
  const motherOpts = snap.investments.filter(i => i.type === 'ganado' && i.status === 'activa').flatMap(i => {
    const us = snap.investmentUnits.filter(u => u.investment_id === i.id && u.status === 'activa')
    if (us.length) return us.map(u => ({ v: 'u:' + u.id, l: u.label === i.name ? u.label : `${u.label} · ${i.name}` }))
    return snap.investmentUnits.some(u => u.investment_id === i.id) ? [] : [{ v: 'i:' + i.id, l: i.name }]
  })
  async function save(e: React.FormEvent) {
    e.preventDefault(); setErr('')
    if (isCria) {
      if (!mother) return setErr('Elige la mamá')
      const c = cost.trim() ? parseMoney(cost) : 0; if (c == null) return setErr('Revisa los gastos de parto')
      try {
        await repo.addCria({ name: name.trim(), born: date, cost: c, owner, notes: notes.trim() || null, motherUnit: mother.startsWith('u:') ? mother.slice(2) : null, motherInv: mother.startsWith('i:') ? mother.slice(2) : null })
        onSaved(); onClose()
      } catch (e) { setErr((e as Error).message) }
      return
    }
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
        {type === 'ganado' && <><label className="f">¿Es compra o cría?</label>
          <div className="seg" style={{ margin: 0 }}><button type="button" className={origin === 'compra' ? 'on' : ''} onClick={() => setOrigin('compra')}>🛒 Compra</button><button type="button" className={origin === 'cria' ? 'on' : ''} onClick={() => setOrigin('cria')}>🍼 Cría</button></div></>}
        {isCria && <><label className="f">¿Quién es la mamá?</label>
          <select required value={mother} onChange={e => setMother(e.target.value)}><option value="">Elige la mamá…</option>{motherOpts.map(o => <option key={o.v} value={o.v}>{o.l}</option>)}</select>
          {motherOpts.length === 0 && <div className="muted xs">Primero registra la mamá (como compra) para poder relacionarla.</div>}</>}
        <label className="f">{isCria ? 'Nombre de la cría' : 'Nombre'}</label><input required maxLength={80} value={name} onChange={e => setName(e.target.value)} placeholder={isCria ? 'Ej: Tapete' : type === 'ganado' ? 'Ej: Lote novillas diciembre' : 'Ej: Kia Stonic 2022'} />
        {!isCria && TYPES[type].fields.map(([k, l]) => <div key={k}><label className="f">{l}</label><input maxLength={60} value={details[k] ?? ''} onChange={e => setDetails({ ...details, [k]: e.target.value })} /></div>)}
        <label className="f">{isCria ? 'Gastos de parto u otros (opcional)' : 'Costo de compra'}</label><input required={!isCria} inputMode="decimal" placeholder={isCria ? '0 si no hubo' : ''} value={cost} onChange={e => setCost(e.target.value)} />
        <label className="f">{isCria ? 'Fecha de nacimiento' : 'Fecha de compra'}</label><input type="date" required value={date} onChange={e => setDate(e.target.value)} />
        <label className="f">¿De quién es?</label><select value={owner} onChange={e => setOwner(e.target.value)}>{snap.members.map(m => <option key={m.user_id} value={m.user_id}>{m.display_name}</option>)}</select>
        <label className="f">Notas</label><textarea maxLength={1000} rows={2} value={notes} onChange={e => setNotes(e.target.value)} />
        <button className="btn block">Guardar inversión</button>
        {err && <div className="err">{err}</div>}
      </form>
    </div>
  )
}
