import { useRef, useState } from 'react'
import type { Repo } from '../lib/repo'
import type { Kind, Scope, Snapshot } from '../lib/types'
import { basicIncomeAt, fmt, todayStr } from '../lib/finance'
import { matchCategory, parseDocument, parseMoney } from '../lib/ocrParse'

export function TxForm({ snap, repo, userId, onClose, onSaved }: { snap: Snapshot; repo: Repo; userId: string; onClose: () => void; onSaved: () => void }) {
  const [kind, setKind] = useState<Kind>('gasto')
  const [scope, setScope] = useState<Scope>('hogar')
  const [catId, setCatId] = useState('')
  const [amount, setAmount] = useState('')
  const [date, setDate] = useState(todayStr())
  const [who, setWho] = useState(userId)
  const [desc, setDesc] = useState('')
  const [basic, setBasic] = useState('')
  const [updBasic, setUpdBasic] = useState(false)
  const [err, setErr] = useState(''); const [info, setInfo] = useState(''); const [busy, setBusy] = useState(false)
  const [ocr, setOcr] = useState<number | null>(null)
  const fileRef = useRef<HTMLInputElement>(null)
  const cats = snap.categories.filter(c => c.kind === kind)

  function pickCat(id: string) {
    setCatId(id)
    const c = snap.categories.find(x => x.id === id)
    if (c && kind === 'gasto') setScope(c.default_scope) // ej: Luz -> Hogar automáticamente
  }
  function changeKind(k: Kind) { setKind(k); setCatId(''); setScope(k === 'ingreso' ? 'personal' : 'hogar') }

  async function onFile(f: File | undefined) {
    if (!f) return
    if (!f.type.startsWith('image/') || f.size > 15_000_000) return setErr('Usa una foto (JPG/PNG) de menos de 15 MB')
    setErr(''); setInfo(''); setOcr(0)
    try {
      const { readImage } = await import('../lib/ocr')
      const text = await readImage(f, p => setOcr(p))
      const s = parseDocument(text)
      changeKind(s.kind)
      setScope(s.scope)
      const c = matchCategory(snap.categories, s.categoryName, s.kind)
      if (c) { setCatId(c.id); if (s.kind === 'gasto') setScope(c.default_scope) }
      if (s.amount) setAmount(String(Math.round(s.amount)))
      if (s.date) setDate(s.date)
      setDesc(s.description)
      if (s.basicSalary) {
        setBasic(String(Math.round(s.basicSalary)))
        const cur = basicIncomeAt(snap.incomeBases, who, s.date ?? date)
        setUpdBasic(Math.round(s.basicSalary) !== Math.round(cur))
      }
      setInfo(s.amount ? 'Leí el documento. Revisa los datos antes de guardar.' : 'No encontré el valor. Escríbelo a mano.')
    } catch (e) { setErr('No pude leer la imagen: ' + (e as Error).message) } finally { setOcr(null) }
  }

  async function save(e: React.FormEvent) {
    e.preventDefault(); setErr('')
    const n = parseMoney(amount)
    if (!n || n <= 0) return setErr('Escribe un valor válido')
    if (!date) return setErr('Escribe la fecha')
    setBusy(true)
    try {
      await repo.insert('transactions', {
        kind, scope: kind === 'ingreso' ? 'personal' : scope, category_id: catId || null, amount: n, date,
        user_id: who, description: desc.trim().slice(0, 200) || null, is_basic_income: kind === 'ingreso' && updBasic,
      })
      const b = parseMoney(basic)
      if (kind === 'ingreso' && updBasic && b) {
        const exists = snap.incomeBases.find(x => x.user_id === who && x.effective_from === date)
        if (exists) await repo.update('income_bases', { id: exists.id }, { amount: b })
        else await repo.insert('income_bases', { user_id: who, amount: b, effective_from: date })
      }
      onSaved(); onClose()
    } catch (e) { setErr((e as Error).message) } finally { setBusy(false) }
  }

  return (
    <div className="sheet-bg" onClick={onClose}>
      <form className="sheet" onClick={e => e.stopPropagation()} onSubmit={save}>
        <div className="row"><h3>Nuevo movimiento</h3><button type="button" className="linkbtn" onClick={onClose}>Cerrar</button></div>
        <button type="button" className="btn secondary block" style={{ marginTop: 4 }} onClick={() => fileRef.current?.click()} disabled={ocr != null}>
          {ocr != null ? `Leyendo… ${Math.round(ocr * 100)}%` : '📷 Leer desprendible o factura'}
        </button>
        <input ref={fileRef} type="file" accept="image/*" capture="environment" hidden onChange={e => { void onFile(e.target.files?.[0]); e.target.value = '' }} />
        {info && <div className="ok">{info}</div>}
        <label className="f">Tipo</label>
        <div className="seg"><button type="button" className={kind === 'gasto' ? 'on' : ''} onClick={() => changeKind('gasto')}>Gasto</button><button type="button" className={kind === 'ingreso' ? 'on' : ''} onClick={() => changeKind('ingreso')}>Ingreso</button></div>
        <label className="f">Categoría</label>
        <select value={catId} onChange={e => pickCat(e.target.value)}>
          <option value="">Selecciona…</option>
          {cats.map(c => <option key={c.id} value={c.id}>{c.icon} {c.name}{kind === 'gasto' && c.default_scope === 'hogar' ? ' (hogar)' : ''}</option>)}
        </select>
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
        {kind === 'ingreso' && <>
          <label className="f"><input type="checkbox" style={{ width: 'auto', marginRight: 6 }} checked={updBasic} onChange={e => setUpdBasic(e.target.checked)} />Actualizar ingreso básico (cambia el reparto del hogar desde esta fecha)</label>
          {updBasic && <input inputMode="decimal" value={basic} onChange={e => setBasic(e.target.value)} placeholder="Salario básico" />}
        </>}
        <button className="btn block" disabled={busy}>{busy ? 'Guardando…' : 'Guardar'}</button>
        {err && <div className="err">{err}</div>}
      </form>
    </div>
  )
}
