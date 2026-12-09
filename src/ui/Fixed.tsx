import { useState } from 'react'
import type { Repo } from '../lib/repo'
import type { Kind, Scope, Snapshot } from '../lib/types'
import { fmt, periodAt, todayStr } from '../lib/finance'
import { parseMoney } from '../lib/ocrParse'

export function FixedSheet({ snap, repo, userId, onClose, onChange }: { snap: Snapshot; repo: Repo; userId: string; onClose: () => void; onChange: () => void }) {
  const [kind, setKind] = useState<Kind>('gasto')
  const [scope, setScope] = useState<Scope>('hogar')
  const [catId, setCatId] = useState('')
  const [desc, setDesc] = useState('')
  const [amount, setAmount] = useState('')
  const [day, setDay] = useState('5')
  const [who, setWho] = useState(userId)
  const [err, setErr] = useState('')
  const name = (id: string) => snap.members.find(m => m.user_id === id)?.display_name ?? '—'
  const cat = (id: string | null) => snap.categories.find(c => c.id === id)
  const items = snap.recurringItems
  const total = (k: Kind) => items.filter(i => i.active && i.kind === k).reduce((a, i) => a + Number(i.amount), 0)
  const canEdit = (i: { created_by?: string; user_id: string }) => !i.created_by || i.created_by === userId || i.user_id === userId

  async function add(e: React.FormEvent) {
    e.preventDefault(); setErr('')
    const n = parseMoney(amount); const d = Number(day)
    if (!n) return setErr('Escribe el valor')
    if (!desc.trim()) return setErr('Escribe un nombre (ej: Arriendo)')
    if (!(d >= 1 && d <= 31)) return setErr('Día entre 1 y 31')
    if (kind === 'ingreso' && who !== userId) return setErr('Cada uno registra sus propios ingresos fijos')
    try {
      await repo.insert('recurring_items', { kind, scope: kind === 'ingreso' ? 'personal' : scope, category_id: catId || null, amount: n, day_of_month: d, user_id: who, description: desc.trim().slice(0, 120), active: true })
      const p = periodAt(snap.household.cycle_history ?? [], todayStr())
      await repo.applyRecurring(p.start, p.end)
      setDesc(''); setAmount(''); onChange()
    } catch (e) { setErr((e as Error).message) }
  }
  async function toggle(id: string, active: boolean) { setErr(''); try { await repo.update('recurring_items', { id }, { active }); onChange() } catch (e) { setErr((e as Error).message) } }
  async function del(id: string) { if (!window.confirm('¿Eliminar este fijo? Los movimientos ya cargados se conservan.')) return; setErr(''); try { await repo.remove('recurring_items', id); onChange() } catch (e) { setErr((e as Error).message) } }

  return (
    <div className="sheet-bg" onClick={onClose}>
      <div className="sheet" onClick={e => e.stopPropagation()}>
        <div className="row"><h3>📌 Fijos de cada mes</h3><button className="linkbtn" onClick={onClose}>Cerrar</button></div>
        <p className="muted">Se cargan solos al empezar cada periodo. Si un mes cambia el valor, edita ese movimiento en Movimientos.</p>
        <div className="grid2"><div className="tile coral"><div className="lbl">Gastos fijos</div><div className="val">{fmt(total('gasto'))}</div></div><div className="tile teal"><div className="lbl">Ingresos fijos</div><div className="val">{fmt(total('ingreso'))}</div></div></div>
        <div className="card" style={{ marginTop: 12 }}>
          {items.length === 0 && <p className="muted center">Aún no hay fijos.</p>}
          {items.map(i => (
            <div className="tx" key={i.id} style={{ opacity: i.active ? 1 : 0.5 }}>
              <div className="ic">{cat(i.category_id)?.icon ?? '📌'}</div>
              <div className="body"><div>{i.description}</div><div className="muted xs">Día {i.day_of_month} · {name(i.user_id)} · <span className={'chip ' + (i.kind === 'ingreso' ? 'ingreso' : i.scope)}>{i.kind === 'ingreso' ? 'Ingreso' : i.scope === 'hogar' ? 'Hogar' : 'Personal'}</span></div></div>
              <div className="center"><strong>{fmt(i.amount)}</strong>
                {canEdit(i) && <div className="xs"><button className="linkbtn xs" onClick={() => toggle(i.id, !i.active)}>{i.active ? 'pausar' : 'activar'}</button> · <button className="linkbtn xs" onClick={() => del(i.id)}>eliminar</button></div>}
              </div>
            </div>
          ))}
        </div>
        <form className="card" onSubmit={add}>
          <h2>Agregar fijo</h2>
          <div className="seg"><button type="button" className={kind === 'gasto' ? 'on' : ''} onClick={() => { setKind('gasto'); setCatId('') }}>Gasto</button><button type="button" className={kind === 'ingreso' ? 'on' : ''} onClick={() => { setKind('ingreso'); setCatId(''); setWho(userId) }}>Ingreso</button></div>
          <label className="f">Nombre</label><input maxLength={120} value={desc} onChange={e => setDesc(e.target.value)} placeholder={kind === 'gasto' ? 'Ej: Arriendo, Ahorro, Salud' : 'Ej: Salario'} />
          <label className="f">Categoría</label>
          <select value={catId} onChange={e => { setCatId(e.target.value); const c = snap.categories.find(x => x.id === e.target.value); if (c && kind === 'gasto') setScope(c.default_scope); if (c && !desc) setDesc(c.name) }}>
            <option value="">Selecciona…</option>
            {snap.categories.filter(c => c.kind === kind).map(c => <option key={c.id} value={c.id}>{c.icon} {c.name}</option>)}
          </select>
          {kind === 'gasto' && <><label className="f">¿De quién es?</label><div className="seg hogar"><button type="button" className={scope === 'hogar' ? 'on' : ''} onClick={() => setScope('hogar')}>🏠 Hogar</button><button type="button" className={scope === 'personal' ? 'on' : ''} onClick={() => setScope('personal')}>🙋 Personal</button></div></>}
          <div className="grid2"><div><label className="f">Valor</label><input inputMode="decimal" value={amount} onChange={e => setAmount(e.target.value)} /></div><div><label className="f">Día del mes</label><input inputMode="numeric" value={day} onChange={e => setDay(e.target.value)} /></div></div>
          <label className="f">{kind === 'gasto' ? '¿Quién lo paga?' : '¿Quién lo recibe?'}</label>
          <select value={who} onChange={e => setWho(e.target.value)}>{snap.members.map(m => <option key={m.user_id} value={m.user_id}>{m.display_name}</option>)}</select>
          <button className="btn block">Guardar fijo</button>
          {err && <div className="err">{err}</div>}
        </form>
      </div>
    </div>
  )
}
