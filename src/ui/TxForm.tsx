import { useRef, useState } from 'react'
import type { Repo } from '../lib/repo'
import type { Kind, Scope, Snapshot, Transaction } from '../lib/types'
import { basicIncomeAt, fmt, periodAt, shares, todayStr } from '../lib/finance'
import { matchCategory, parseDocument, parseMoney } from '../lib/ocrParse'

export function TxForm({ snap, repo, userId, onClose, onSaved, editing }: { snap: Snapshot; repo: Repo; userId: string; onClose: () => void; onSaved: () => void; editing?: Transaction }) {
  const [kind, setKind] = useState<Kind>(editing?.kind ?? 'gasto')
  const [scope, setScope] = useState<Scope>(editing?.scope ?? 'hogar')
  const [catId, setCatId] = useState(editing?.category_id ?? '')
  const [amount, setAmount] = useState(editing ? String(Math.round(Number(editing.amount))) : '')
  const [date, setDate] = useState(editing?.date ?? todayStr())
  const [who, setWho] = useState(editing?.user_id ?? userId)
  const [desc, setDesc] = useState(editing?.description ?? '')
  const [basic, setBasic] = useState('')
  const [updBasic, setUpdBasic] = useState(false)
  const [err, setErr] = useState(''); const [info, setInfo] = useState(''); const [busy, setBusy] = useState(false)
  const [ocr, setOcr] = useState<number | null>(null)
  const fileRef = useRef<HTMLInputElement>(null)
  const camRef = useRef<HTMLInputElement>(null)
  const [sent, setSent] = useState<string | null>(null)
  // Desprendible: extras (ingreso personal) y descuentos (gastos personales, cada uno puede pasarse a hogar)
  const [extras, setExtras] = useState('')
  const [deds, setDeds] = useState<{ label: string; amount: string; categoryName: string; scope: Scope | 'nomina'; on: boolean }[]>([])
  const cats = snap.categories.filter(c => c.kind === kind)

  function pickCat(id: string) {
    setCatId(id)
    const c = snap.categories.find(x => x.id === id)
    if (c) setScope(c.default_scope) // ej: Luz -> Hogar; Salario -> ingreso del hogar
  }
  function changeKind(k: Kind) { setKind(k); setCatId(''); setScope('hogar'); if (k === 'ingreso') setWho(userId) }

  async function onFile(f: File | undefined) {
    if (!f) return
    const isPdf = f.type === 'application/pdf' || /\.pdf$/i.test(f.name)
    if ((!f.type.startsWith('image/') && !isPdf) || f.size > 15_000_000) return setErr('Usa una foto (JPG/PNG) o un PDF de menos de 15 MB')
    setErr(''); setInfo(''); setOcr(0)
    try {
      const { readImage, readPdf } = await import('../lib/ocr')
      const text = isPdf ? await readPdf(f, p => setOcr(p)) : await readImage(f, p => setOcr(p))
      const s = parseDocument(text)
      changeKind(s.kind)
      setScope(s.scope)
      const c = matchCategory(snap.categories, s.categoryName, s.kind)
      if (c) { setCatId(c.id); if (s.kind === 'gasto') setScope(c.default_scope) }
      if (s.kind === 'ingreso') setScope(s.scope)
      setExtras(s.extras ? String(s.extras) : '')
      setDeds((s.deductions ?? []).map(d => ({ label: d.label, amount: String(d.amount), categoryName: d.categoryName, scope: d.fromIncome ? 'nomina' : 'personal', on: true })))
      if (s.amount) setAmount(String(Math.round(s.amount)))
      if (s.date) setDate(s.date)
      setDesc(s.description)
      if (s.basicSalary) {
        setBasic(String(Math.round(s.basicSalary)))
        const cur = basicIncomeAt(snap.incomeBases, userId, s.date ?? date)
        setUpdBasic(Math.round(s.basicSalary) !== Math.round(cur))
      }
      setInfo(!s.amount ? 'No encontré el valor. Escríbelo a mano.'
        : s.kind === 'ingreso' && s.basicSalary ? `Ingreso del hogar: solo el sueldo básico de este pago, ${fmt(s.amount)} (básico mensual ${fmt(s.basicSalary)}). ${s.extras ? `Extras ${fmt(s.extras)} van como ingreso personal. ` : ''}${s.deductions?.some(d => d.fromIncome) ? `Salud, pensión y retención se restan del ingreso del hogar. ` : ''}${s.deductions?.some(d => !d.fromIncome) ? `Los demás descuentos van como gastos personales. ` : ''}Revisa abajo antes de guardar.`
        : 'Leí el documento. Revisa los datos antes de guardar.')
    } catch (e) {
      const msg = (e as Error).message
      // La app abierta es de una versión anterior y el lector ya cambió en el servidor: recargar trae la versión nueva
      if (/dynamically imported module|Importing a module script failed|error loading dynamically|Failed to fetch/i.test(msg)) {
        setErr('Hay una versión nueva de la app. Se va a recargar; luego vuelve a cargar el archivo.')
        setTimeout(() => location.reload(), 1500)
      } else setErr((isPdf ? 'No pude leer el PDF: ' : 'No pude leer la imagen: ') + msg)
    } finally { setOcr(null) }
  }

  async function save(e: React.FormEvent) {
    e.preventDefault(); setErr('')
    const n = parseMoney(amount)
    if (!n || n <= 0) return setErr('Escribe un valor válido')
    if (!date) return setErr('Escribe la fecha')
    const b = kind === 'ingreso' && updBasic ? parseMoney(basic) : null
    if (kind === 'ingreso' && updBasic && (!b || b <= 0)) return setErr('Escribe el ingreso básico o desmarca la casilla')
    if (kind === 'ingreso' && who !== userId) return setErr('Cada uno registra sus propios ingresos')
    // Descuentos de ley (salud, pensión, retención) salen del sueldo: el ingreso del hogar queda neto de ellos
    const legal = kind === 'ingreso' && !editing ? deds.filter(d => d.on && d.scope === 'nomina') : []
    const legalSum = legal.reduce((a, d) => a + (parseMoney(d.amount) ?? 0), 0)
    if (legalSum >= n) return setErr('Los descuentos de ley no pueden ser mayores que el ingreso')
    const amt = n - legalSum
    const autoDesc = legal.length ? `básico ${fmt(n)} − ${legal.map(d => d.label.replace(/ \(.*\)/, '').toLowerCase()).join(', ')} ${fmt(legalSum)}` : ''
    setBusy(true)
    if (editing) {
      try {
        await repo.update('transactions', { id: editing.id }, { kind, scope, category_id: catId || null, amount: n, date, user_id: who, description: desc.trim().slice(0, 200) || null })
        onSaved(); onClose()
      } catch (e) { setErr((e as Error).message) } finally { setBusy(false) }
      return
    }
    try {
      await repo.addTransaction({
        kind, scope, category_id: catId || null, amount: amt, date,
        user_id: who, description: [autoDesc && (!desc.trim() || desc.trim() === 'Nómina: salario básico') ? 'Nómina' : desc.trim(), autoDesc].filter(Boolean).join(': ').slice(0, 200) || null,
      }, b)
      // Del desprendible: extras como ingreso personal y descuentos como gastos (personales salvo que se marquen de hogar)
      const ex = kind === 'ingreso' ? parseMoney(extras) : null
      if (ex && ex > 0) {
        const c = matchCategory(snap.categories, 'Otros ingresos', 'ingreso')
        await repo.addTransaction({ kind: 'ingreso', scope: 'personal', category_id: c?.id ?? null, amount: ex, date, user_id: who, description: 'Extras del desprendible (primas, comisiones, horas extra, bonos)' }, null)
      }
      if (kind === 'ingreso') for (const d of deds) {
        const v = parseMoney(d.amount); if (!d.on || !v || v <= 0 || d.scope === 'nomina') continue
        const c = matchCategory(snap.categories, d.categoryName, 'gasto')
        await repo.addTransaction({ kind: 'gasto', scope: d.scope, category_id: c?.id ?? null, amount: v, date, user_id: who, description: `Descuento nómina: ${d.label}`.slice(0, 200) }, null)
      }
      onSaved()
      if (kind === 'ingreso' && (ex || deds.some(d => d.on))) { onClose(); return }
      if (kind === 'gasto' && scope === 'hogar' && snap.members.length === 2) {
        const p = periodAt(snap.household.cycle_history ?? [], date)
        const sh = shares(snap.members, snap.incomeBases, p)
        const other = snap.members.find(m => m.user_id !== userId)!
        const payer = snap.members.find(m => m.user_id === who)?.display_name ?? ''
        const c = snap.categories.find(x => x.id === catId)
        const part = Math.round(n * sh[other.user_id])
        setSent(`🏡 ${payer} pagó ${c?.name ?? desc ?? 'un gasto del hogar'}${desc && c && desc !== c.name ? ` (${desc})` : ''}: ${fmt(n)} el ${date}.\nTu parte (${Math.round(sh[other.user_id] * 100)}%): ${fmt(part)}.\n${location.origin}${location.pathname}`)
      } else onClose()
    } catch (e) { setErr((e as Error).message) } finally { setBusy(false) }
  }

  if (sent) return (
    <div className="sheet-bg" onClick={onClose}>
      <div className="sheet center" onClick={e => e.stopPropagation()}>
        <div style={{ fontSize: 44 }}>✅</div>
        <h3>Gasto del hogar guardado</h3>
        <p className="muted">Tu pareja ya lo ve en su app. ¿Le avisas por WhatsApp?</p>
        <pre className="card" style={{ whiteSpace: 'pre-wrap', textAlign: 'left', fontFamily: 'inherit', fontSize: 14 }}>{sent}</pre>
        <a className="btn block" style={{ display: 'block', textDecoration: 'none', background: '#25d366' }} href={`https://wa.me/?text=${encodeURIComponent(sent)}`} target="_blank" rel="noopener noreferrer" onClick={() => setTimeout(onClose, 300)}>💬 Avisar por WhatsApp</a>
        <button className="btn secondary block" onClick={onClose}>Listo</button>
      </div>
    </div>
  )

  return (
    <div className="sheet-bg" onClick={onClose}>
      <form className="sheet" onClick={e => e.stopPropagation()} onSubmit={save}>
        <div className="row"><h3>{editing ? 'Editar movimiento' : 'Nuevo movimiento'}</h3><button type="button" className="linkbtn" onClick={onClose}>Cerrar</button></div>
        {editing ? null : ocr != null
          ? <div className="ok center">Leyendo documento… {Math.round(ocr * 100)}%</div>
          : <><div className="muted xs" style={{ marginTop: 4 }}>Leer desprendible o factura:</div>
            <div className="grid2" style={{ marginTop: 4 }}>
              <button type="button" className="btn secondary" onClick={() => camRef.current?.click()}>📷 Tomar foto</button>
              <button type="button" className="btn secondary" onClick={() => fileRef.current?.click()}>📎 Cargar archivo</button>
            </div></>}
        <input ref={camRef} type="file" accept="image/*" capture="environment" hidden onChange={e => { void onFile(e.target.files?.[0]); e.target.value = '' }} />
        <input ref={fileRef} type="file" accept="image/*,application/pdf,.pdf" hidden onChange={e => { void onFile(e.target.files?.[0]); e.target.value = '' }} />
        {info && <div className="ok">{info}</div>}
        <label className="f">Tipo</label>
        <div className="seg"><button type="button" className={kind === 'gasto' ? 'on' : ''} onClick={() => changeKind('gasto')}>Gasto</button><button type="button" className={kind === 'ingreso' ? 'on' : ''} onClick={() => changeKind('ingreso')}>Ingreso</button></div>
        <label className="f">Categoría</label>
        <select value={catId} onChange={e => pickCat(e.target.value)}>
          <option value="">Selecciona…</option>
          {cats.map(c => <option key={c.id} value={c.id}>{c.icon} {c.name}{kind === 'gasto' && c.default_scope === 'hogar' ? ' (hogar)' : ''}</option>)}
        </select>
        {kind === 'ingreso' && <>
          <label className="f">¿Qué tipo de ingreso es?</label>
          <div className="seg hogar"><button type="button" className={scope === 'hogar' ? 'on' : ''} onClick={() => setScope('hogar')}>🏠 Nómina básica (hogar)</button><button type="button" className={scope === 'personal' ? 'on' : ''} onClick={() => setScope('personal')}>🙋 Extra / personal</button></div>
        </>}
        {kind === 'gasto' && <>
          <label className="f">¿De quién es el gasto?</label>
          <div className="seg hogar"><button type="button" className={scope === 'hogar' ? 'on' : ''} onClick={() => setScope('hogar')}>🏠 Hogar (se reparte)</button><button type="button" className={scope === 'personal' ? 'on' : ''} onClick={() => setScope('personal')}>🙋 Personal</button></div>
        </>}
        <label className="f">Valor</label>
        <input inputMode="decimal" required value={amount} onChange={e => setAmount(e.target.value)} placeholder="Ej: 185000" />
        {parseMoney(amount) ? <div className="muted xs">{fmt(parseMoney(amount)!)}</div> : null}
        <label className="f">Fecha</label><input type="date" required value={date} onChange={e => setDate(e.target.value)} />
        <label className="f">{kind === 'gasto' ? '¿Quién pagó?' : '¿Quién lo recibió?'}</label>
        <select value={who} onChange={e => setWho(e.target.value)}>{snap.members.map(m => <option key={m.user_id} value={m.user_id}>{m.display_name}</option>)}</select>
        <label className="f">Descripción (opcional)</label><input maxLength={200} value={desc} onChange={e => setDesc(e.target.value)} />
        {kind === 'ingreso' && !editing && (extras || deds.length > 0) && <div className="card" style={{ marginTop: 12, padding: 12 }}>
          <h2 style={{ fontSize: 15 }}>Del desprendible también se registra</h2>
          <label className="f" style={{ marginTop: 0 }}>💰 Extras: primas, comisiones, horas extra (ingreso personal)</label>
          <input inputMode="decimal" value={extras} onChange={e => setExtras(e.target.value)} placeholder="0 si no hay" />
          {deds.length > 0 && <label className="f">📉 Descuentos: salud, pensión y retención se restan del ingreso del hogar; los demás son gastos personales (o de hogar si son compartidos)</label>}
          {deds.map((d, i) => <div key={i} style={{ padding: '6px 0', borderTop: '1px dashed var(--line)' }}>
            <div className="row" style={{ padding: 0 }}><label className="xs" style={{ display: 'flex', alignItems: 'center', gap: 6 }}><input type="checkbox" style={{ width: 'auto' }} checked={d.on} onChange={e => setDeds(deds.map((x, j) => j === i ? { ...x, on: e.target.checked } : x))} />{d.label}</label>
              <input style={{ maxWidth: 120, padding: '6px 8px' }} inputMode="decimal" value={d.amount} onChange={e => setDeds(deds.map((x, j) => j === i ? { ...x, amount: e.target.value } : x))} /></div>
            <div className="seg" style={{ marginTop: 4 }}><button type="button" className={d.scope === 'nomina' ? 'on' : ''} onClick={() => setDeds(deds.map((x, j) => j === i ? { ...x, scope: 'nomina' } : x))}>➖ Del sueldo</button><button type="button" className={d.scope === 'personal' ? 'on' : ''} onClick={() => setDeds(deds.map((x, j) => j === i ? { ...x, scope: 'personal' } : x))}>🙋 Personal</button><button type="button" className={d.scope === 'hogar' ? 'on' : ''} onClick={() => setDeds(deds.map((x, j) => j === i ? { ...x, scope: 'hogar' } : x))}>🏠 Hogar</button></div>
          </div>)}
          {(() => { const n0 = parseMoney(amount) ?? 0; const ls = deds.filter(d => d.on && d.scope === 'nomina').reduce((a, d) => a + (parseMoney(d.amount) ?? 0), 0)
            return ls > 0 ? <div className="row" style={{ borderTop: '2px solid var(--line)', marginTop: 6 }}><span>🏠 Ingreso del hogar neto<span className="muted xs"> ({fmt(n0)} − {fmt(ls)})</span></span><strong className="pos">{fmt(n0 - ls)}</strong></div> : null })()}
        </div>}
        {kind === 'ingreso' && !editing && <>
          <label className="f"><input type="checkbox" style={{ width: 'auto', marginRight: 6 }} checked={updBasic} onChange={e => setUpdBasic(e.target.checked)} />Actualizar ingreso básico (cambia el reparto del hogar desde esta fecha)</label>
          {updBasic && <input inputMode="decimal" value={basic} onChange={e => setBasic(e.target.value)} placeholder="Salario básico" />}
        </>}
        <button className="btn block" disabled={busy}>{busy ? 'Guardando…' : 'Guardar'}</button>
        {err && <div className="err">{err}</div>}
      </form>
    </div>
  )
}
