import { useRef, useState } from 'react'
import type { Repo, User } from '../lib/repo'
import { loadBg, MAX_PHOTOS, saveBg, shrinkPhoto } from '../lib/background'
import type { BgSettings } from '../lib/background'
import type { Snapshot } from '../lib/types'
import { basicIncomeAt, fmt, todayStr } from '../lib/finance'
import { parseMoney } from '../lib/ocrParse'
import { toCsv } from '../lib/csv'

const DAYS = [5, 10, 15, 20, 25, 30]

export function Settings({ snap, repo, user, onChange }: { snap: Snapshot; repo: Repo; user: User; onChange: () => void }) {
  const me = snap.members.find(m => m.user_id === user.id)!
  const [hname, setHname] = useState(snap.household.name)
  const [cycle, setCycle] = useState(snap.household.cycle_start_day)
  const [dname, setDname] = useState(me.display_name)
  const [freq, setFreq] = useState(me.pay_frequency)
  const [days, setDays] = useState<number[]>(me.pay_days)
  const [basic, setBasic] = useState(String(basicIncomeAt(snap.incomeBases, user.id, todayStr()) || ''))
  const [from, setFrom] = useState(todayStr())
  const [msg, setMsg] = useState(''); const [err, setErr] = useState('')
  const run = async (f: () => Promise<void>, ok: string) => { setErr(''); setMsg(''); try { await f(); setMsg(ok); onChange() } catch (e) { setErr((e as Error).message) } }

  function toggleDay(d: number) {
    const max = freq === 'mensual' ? 1 : 2
    let next = days.includes(d) ? days.filter(x => x !== d) : [...days, d].sort((a, b) => a - b)
    if (next.length > max) next = next.slice(-max)
    setDays(next)
  }
  function exportCsv() {
    const name = (id: string) => snap.members.find(m => m.user_id === id)?.display_name ?? ''
    const cat = (id: string | null) => snap.categories.find(c => c.id === id)?.name ?? ''
    const csv = toCsv(['fecha', 'tipo', 'ambito', 'categoria', 'valor', 'persona', 'descripcion'],
      snap.transactions.map(t => [t.date, t.kind, t.scope, cat(t.category_id), t.amount, name(t.user_id), t.description ?? '']))
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob(['﻿' + csv], { type: 'text/csv' })); a.download = `historial-${todayStr()}.csv`; a.click()
  }
  const history = snap.incomeBases.filter(b => b.user_id === user.id).sort((a, b) => b.effective_from.localeCompare(a.effective_from))

  return (
    <>
      <div className="card">
        <h2>Mi ingreso básico</h2>
        <p className="muted">Con este valor se calcula cuánto asume cada uno de los gastos del hogar. Al cambiarlo, los periodos anteriores conservan su reparto.</p>
        <div className="grid2"><input inputMode="decimal" value={basic} onChange={e => setBasic(e.target.value)} placeholder="Salario básico" /><input type="date" value={from} onChange={e => setFrom(e.target.value)} /></div>
        <button className="btn block" onClick={() => run(async () => {
          const n = parseMoney(basic); if (n == null) throw new Error('Valor inválido')
          const ex = snap.incomeBases.find(b => b.user_id === user.id && b.effective_from === from)
          if (ex) await repo.update('income_bases', { id: ex.id }, { amount: n }); else await repo.insert('income_bases', { user_id: user.id, amount: n, effective_from: from })
        }, 'Ingreso básico actualizado')}>Guardar ingreso básico</button>
        {history.map(h => <div className="row" key={h.id}><span className="muted">Desde {h.effective_from}</span><strong>{fmt(h.amount)}</strong></div>)}
      </div>
      <SetupCheck repo={repo} />
      <Budgets snap={snap} repo={repo} onChange={onChange} />
      <div className="card">
        <h2>Mis pagos</h2>
        <div className="seg"><button className={freq === 'mensual' ? 'on' : ''} onClick={() => { setFreq('mensual'); setDays(days.slice(-1)) }}>Mensual</button><button className={freq === 'quincenal' ? 'on' : ''} onClick={() => setFreq('quincenal')}>Quincenal</button></div>
        <label className="f">Día(s) de pago {freq === 'quincenal' ? '(elige 2)' : '(elige 1)'}</label>
        <div className="seg">{DAYS.map(d => <button key={d} className={days.includes(d) ? 'on' : ''} onClick={() => toggleDay(d)}>{d}</button>)}</div>
        <label className="f">Mi nombre</label><input maxLength={40} value={dname} onChange={e => setDname(e.target.value)} />
        <button className="btn block" onClick={() => run(async () => {
          if (!days.length || (freq === 'quincenal' && days.length !== 2)) throw new Error('Elige los días de pago')
          await repo.update('members', { household_id: snap.household.id, user_id: user.id }, { display_name: dname.trim(), pay_frequency: freq, pay_days: days })
        }, 'Guardado')}>Guardar</button>
      </div>
      <div className="card">
        <h2>Hogar</h2>
        <label className="f">Nombre</label><input maxLength={80} value={hname} onChange={e => setHname(e.target.value)} />
        <label className="f">El mes empieza el día</label>
        <div className="seg">{[1, 5, 10, 15, 20, 25].map(d => <button key={d} className={cycle === d ? 'on' : ''} onClick={() => setCycle(d)}>{d}</button>)}</div>
        <p className="muted">Cada periodo arranca en cero ese día. El historial anterior se conserva.</p>
        <button className="btn block" onClick={() => run(async () => {
          if (hname.trim() !== snap.household.name) await repo.update('households', { id: snap.household.id }, { name: hname.trim() })
          if (cycle !== snap.household.cycle_start_day) await repo.setCycleStart(cycle)
        }, cycle !== snap.household.cycle_start_day ? `Listo. Los periodos empiezan el día ${cycle} desde la próxima vez que llegue ese día.` : 'Hogar actualizado')}>Guardar hogar</button>
        {snap.members.length < 2 && repo.mode === 'supabase' && (() => {
          const vigente = snap.household.join_code_expires_at && new Date(snap.household.join_code_expires_at) > new Date()
          return <div className="ok">
            {vigente ? <>Código para que tu pareja se una: <strong style={{ fontSize: 18, letterSpacing: 1, wordBreak: 'break-all' }}>{snap.household.join_code}</strong><br />Vence el {new Date(snap.household.join_code_expires_at!).toLocaleDateString('es-CO')} y sirve una sola vez.</> : 'No hay código vigente.'}
            <br /><button className="linkbtn" onClick={() => run(() => repo.rotateJoinCode(), 'Código nuevo generado')}>Generar código nuevo</button>
          </div>
        })()}
        {snap.members.length === 2 && <p className="muted">Integrantes: {snap.members.map(m => m.display_name).join(' y ')}</p>}
      </div>
      {msg && <div className="ok">{msg}</div>}{err && <div className="err">{err}</div>}
      <BackgroundSettings />
      <div className="card">
        <h2>🔔 Avisos</h2>
        <p className="muted">Te avisamos cuando tu pareja registre algo (con la app abierta o en segundo plano).</p>
        <button className="btn secondary block" style={{ marginTop: 0 }} onClick={async () => {
          if (!('Notification' in window)) return setErr('Este navegador no permite notificaciones')
          const r = await Notification.requestPermission()
          if (r === 'granted') setMsg('Avisos activados'); else setErr('No se dieron permisos de notificación')
        }}>Activar notificaciones</button>
      </div>
      <div className="card">
        <button className="btn secondary block" style={{ marginTop: 0 }} onClick={exportCsv}>⬇️ Descargar historial (CSV)</button>
        <button className="btn danger block" onClick={async () => { await repo.signOut(); onChange() }}>Cerrar sesión</button>
        <p className="muted center xs">{user.email}</p>
      </div>
    </>
  )
}

/** Presupuesto mensual por categoría (para los dos). Vacío = sin presupuesto. */
function Budgets({ snap, repo, onChange }: { snap: Snapshot; repo: Repo; onChange: () => void }) {
  const cats = snap.categories.filter(c => c.kind === 'gasto')
  const [vals, setVals] = useState<Record<string, string>>(() => Object.fromEntries(cats.map(c => [c.id, c.monthly_budget ? String(c.monthly_budget) : ''])))
  const [msg, setMsg] = useState(''); const [err, setErr] = useState('')
  async function save() {
    setMsg(''); setErr('')
    try {
      for (const c of cats) {
        const raw = (vals[c.id] ?? '').trim(); const n = raw ? parseMoney(raw) : null
        if (raw && n == null) throw new Error(`Valor inválido en ${c.name}`)
        const cur = c.monthly_budget == null ? null : Number(c.monthly_budget)
        if (cur !== n) await repo.update('categories', { id: c.id }, { monthly_budget: n })
      }
      setMsg('Presupuestos guardados'); onChange()
    } catch (e) { setErr((e as Error).message.includes('monthly_budget') ? 'Falta correr el script 004 en Supabase' : (e as Error).message) }
  }
  return (
    <div className="card">
      <h2>Presupuesto mensual por categoría</h2>
      <p className="muted">Les avisa en Inicio cuando una categoría pasa del 80% o se excede. Deja vacío lo que no quieras controlar.</p>
      {cats.map(c => <div className="row" key={c.id}><span>{c.icon} {c.name}</span><input style={{ maxWidth: 150, padding: '7px 10px' }} inputMode="decimal" placeholder="Sin límite" value={vals[c.id] ?? ''} onChange={e => setVals({ ...vals, [c.id]: e.target.value })} /></div>)}
      <button className="btn block" onClick={save}>Guardar presupuestos</button>
      <NewCategory repo={repo} onChange={onChange} />
      {msg && <div className="ok">{msg}</div>}{err && <div className="err">{err}</div>}
    </div>
  )
}

/** Diagnóstico contra la base real: dice qué script de Supabase falta correr. */
function SetupCheck({ repo }: { repo: Repo }) {
  const [res, setRes] = useState<Awaited<ReturnType<Repo['checkSetup']>> | null>(null); const [busy, setBusy] = useState(false)
  if (repo.mode === 'demo') return null
  const missing = res ? [...new Set(res.filter(r => !r.ok).map(r => r.script))] : []
  return (
    <div className="card">
      <h2>🩺 Revisar instalación</h2>
      <p className="muted">Comprueba en tu base de datos que todo lo que usa la app esté creado.</p>
      <button className="btn secondary block" style={{ marginTop: 4 }} disabled={busy} onClick={async () => { setBusy(true); try { setRes(await repo.checkSetup()) } finally { setBusy(false) } }}>{busy ? 'Revisando…' : 'Revisar ahora'}</button>
      {res && res.map(r => <div className="row" key={r.item}><span>{r.ok ? '✅' : '❌'} {r.item}</span><span className="muted xs">script {r.script}</span></div>)}
      {res && (missing.length ? <div className="err">Falta correr en Supabase: {missing.map(m => `${m}`).join(', ')}. Pídele a Claude el archivo.</div> : <div className="ok">Todo instalado correctamente.</div>)}
    </div>
  )
}

/** Crear una categoría propia (ej. Pensión, Mascotas). */
function NewCategory({ repo, onChange }: { repo: Repo; onChange: () => void }) {
  const [name, setName] = useState(''); const [icon, setIcon] = useState(''); const [scope, setScope] = useState<'personal' | 'hogar'>('personal'); const [kind, setKind] = useState<'gasto' | 'ingreso'>('gasto')
  const [msg, setMsg] = useState(''); const [err, setErr] = useState('')
  async function add() {
    setMsg(''); setErr('')
    if (!name.trim()) return setErr('Escribe el nombre')
    try { await repo.insert('categories', { name: name.trim().slice(0, 40), kind, default_scope: kind === 'ingreso' ? 'personal' : scope, icon: icon.trim().slice(0, 8) || '•' }); setMsg(`Categoría "${name.trim()}" creada`); setName(''); setIcon(''); onChange() }
    catch (e) { const m = (e as Error).message; setErr(/duplicate|unique/i.test(m) ? 'Esa categoría ya existe' : m) }
  }
  return <div style={{ marginTop: 16, borderTop: '1px dashed var(--line)', paddingTop: 12 }}>
    <h2 style={{ fontSize: 15 }}>➕ Nueva categoría</h2>
    <div className="grid2" style={{ gridTemplateColumns: '1fr 70px' }}><input maxLength={40} placeholder="Nombre (ej: Mascotas)" value={name} onChange={e => setName(e.target.value)} /><input maxLength={8} placeholder="🐶" value={icon} onChange={e => setIcon(e.target.value)} /></div>
    <div className="seg" style={{ marginTop: 6 }}><button type="button" className={kind === 'gasto' ? 'on' : ''} onClick={() => setKind('gasto')}>Gasto</button><button type="button" className={kind === 'ingreso' ? 'on' : ''} onClick={() => setKind('ingreso')}>Ingreso</button></div>
    {kind === 'gasto' && <div className="seg" style={{ marginTop: 6 }}><button type="button" className={scope === 'personal' ? 'on' : ''} onClick={() => setScope('personal')}>Personal</button><button type="button" className={scope === 'hogar' ? 'on' : ''} onClick={() => setScope('hogar')}>Hogar (compartido)</button></div>}
    <button className="btn secondary block" style={{ marginTop: 8 }} onClick={add}>Crear categoría</button>
    {msg && <div className="ok">{msg}</div>}{err && <div className="err">{err}</div>}
  </div>
}

function BackgroundSettings() {
  const [s, setS] = useState(loadBg)
  const [err, setErr] = useState(''); const [busy, setBusy] = useState(false)
  const ref = useRef<HTMLInputElement>(null)
  const put = (n: BgSettings) => { try { saveBg(n); setS(n); setErr('') } catch (e) { setErr((e as Error).message) } }
  async function add(files: FileList | null) {
    if (!files?.length) return
    setBusy(true); setErr('')
    try {
      const room = MAX_PHOTOS - s.photos.length
      const imgs = await Promise.all([...files].slice(0, room).map(shrinkPhoto))
      put({ ...s, photos: [...s.photos, ...imgs] })
    } catch (e) { setErr((e as Error).message) } finally { setBusy(false) }
  }
  return (
    <div className="card">
      <h2>🖼️ Fondo</h2>
      <p className="muted">Pon hasta {MAX_PHOTOS} fotos; cada vez que abras la app sale una. Se guardan solo en este celular.</p>
      {s.photos.length > 0 && <div className="thumbs">{s.photos.map((p, i) => <div key={i} style={{ backgroundImage: `url("${p}")` }}><button type="button" aria-label="Quitar foto" onClick={() => put({ ...s, photos: s.photos.filter((_, j) => j !== i) })}>×</button></div>)}</div>}
      {s.photos.length < MAX_PHOTOS && <button type="button" className="btn secondary block" disabled={busy} onClick={() => ref.current?.click()}>{busy ? 'Preparando…' : '📷 Agregar fotos'}</button>}
      <input ref={ref} type="file" accept="image/*" multiple hidden onChange={e => { void add(e.target.files); e.target.value = '' }} />
      {s.photos.length > 0 && <>
        <label className="f">Qué tanto se ve la foto</label>
        <input type="range" min={0.15} max={0.85} step={0.05} value={1 - s.veil} onChange={e => put({ ...s, veil: Math.round((1 - Number(e.target.value)) * 100) / 100 })} style={{ width: "100%", accentColor: "var(--teal)" }} />
        <button type="button" className="linkbtn xs" onClick={() => put({ ...s, photos: [] })}>Quitar fondo</button>
      </>}
      {err && <div className="err">{err}</div>}
    </div>
  )
}
