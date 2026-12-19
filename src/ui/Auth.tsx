import { useState } from 'react'
import type { Repo } from '../lib/repo'

export function AuthScreen({ repo, onDone }: { repo: Repo; onDone: () => void }) {
  const [mode, setMode] = useState<'in' | 'up'>('in')
  const [email, setEmail] = useState(''); const [pw, setPw] = useState('')
  const [err, setErr] = useState(''); const [msg, setMsg] = useState(''); const [busy, setBusy] = useState(false)
  async function submit(e: React.FormEvent) {
    e.preventDefault(); setErr(''); setMsg('')
    if (repo.mode === 'supabase' && pw.length < 8) return setErr('La contraseña debe tener al menos 8 caracteres')
    setBusy(true)
    try {
      if (mode === 'in') { await repo.signIn(email.trim(), pw); onDone() }
      else { const r = await repo.signUp(email.trim(), pw); if (r.needsConfirm) setMsg('Te enviamos un correo para confirmar tu cuenta. Después entra aquí.'); else onDone() }
    } catch (e) { setErr((e as Error).message) } finally { setBusy(false) }
  }
  return (
    <div className="app">
      <div className="hero"><div className="logo">🏡</div><h1>Finanzas del Hogar</h1><p className="muted">Ingresos, gastos e inversiones en pareja</p></div>
      <form className="card" onSubmit={submit}>
        <div className="seg"><button type="button" className={mode === 'in' ? 'on' : ''} onClick={() => setMode('in')}>Entrar</button><button type="button" className={mode === 'up' ? 'on' : ''} onClick={() => setMode('up')}>Crear cuenta</button></div>
        <label className="f">Correo</label><input type="email" required autoComplete="email" value={email} onChange={e => setEmail(e.target.value)} />
        <label className="f">Contraseña</label><input type="password" required minLength={repo.mode === 'supabase' ? 8 : 1} autoComplete={mode === 'in' ? 'current-password' : 'new-password'} value={pw} onChange={e => setPw(e.target.value)} />
        <button className="btn block" disabled={busy}>{busy ? 'Un momento…' : mode === 'in' ? 'Entrar' : 'Crear cuenta'}</button>
        {mode === 'in' && repo.mode === 'supabase' && <p className="center" style={{ margin: '12px 0 0' }}><button type="button" className="linkbtn" onClick={async () => {
          setErr(''); setMsg('')
          if (!email.trim()) return setErr('Escribe tu correo arriba y vuelve a tocar "Olvidé mi contraseña"')
          try { await repo.resetPassword(email.trim()); setMsg(`Te enviamos un correo a ${email.trim()} con un enlace para crear una contraseña nueva. Ábrelo en este mismo celular.`) } catch (e) { setErr((e as Error).message) }
        }}>Olvidé mi contraseña</button></p>}
        {err && <div className="err">{err}</div>}{msg && <div className="ok">{msg}</div>}
        {repo.mode === 'demo' && <p className="muted center">Modo demo: los datos se guardan solo en este dispositivo.</p>}
      </form>
    </div>
  )
}

export function SetupScreen({ repo, onDone }: { repo: Repo; onDone: () => void }) {
  const [mode, setMode] = useState<'new' | 'join'>('new')
  const [name, setName] = useState('Nuestro hogar'); const [me, setMe] = useState(''); const [code, setCode] = useState('')
  const [err, setErr] = useState(''); const [busy, setBusy] = useState(false)
  async function submit(e: React.FormEvent) {
    e.preventDefault(); setErr(''); setBusy(true)
    try { if (mode === 'new') await repo.createHousehold(name.trim(), me.trim()); else await repo.joinHousehold(code.trim(), me.trim()); onDone() }
    catch (e) {
      const m = (e as Error).message
      // Ya es integrante: el problema fue al cargar; volver a cargar muestra el hogar o el error real
      if (/Ya perteneces/i.test(m)) { setErr('Ya perteneces a un hogar. Cargándolo…'); onDone() } else setErr(m)
    } finally { setBusy(false) }
  }
  return (
    <div className="app">
      <div className="hero"><div className="logo">👫</div><h1>Configura tu hogar</h1></div>
      <form className="card" onSubmit={submit}>
        <div className="seg"><button type="button" className={mode === 'new' ? 'on' : ''} onClick={() => setMode('new')}>Crear hogar</button><button type="button" className={mode === 'join' ? 'on' : ''} onClick={() => setMode('join')} disabled={repo.mode === 'demo'}>Unirme con código</button></div>
        <label className="f">Tu nombre</label><input required maxLength={40} value={me} onChange={e => setMe(e.target.value)} placeholder="Ej: Andrés" />
        {mode === 'new'
          ? <><label className="f">Nombre del hogar</label><input required maxLength={80} value={name} onChange={e => setName(e.target.value)} /></>
          : <><label className="f">Código que te compartió tu pareja</label><input required value={code} onChange={e => setCode(e.target.value.toUpperCase())} placeholder="Ej: 4F9A2C1B" /></>}
        <button className="btn block" disabled={busy}>{mode === 'new' ? 'Crear hogar' : 'Unirme'}</button>
        {err && <div className="err">{err}</div>}
        <p className="muted">Uno de los dos crea el hogar. El otro se une con el código que aparece en Ajustes.</p>
        <p className="center"><button type="button" className="linkbtn" onClick={async () => { await repo.signOut(); onDone() }}>Cerrar sesión</button></p>
      </form>
    </div>
  )
}

export function NewPasswordScreen({ repo, onDone }: { repo: Repo; onDone: () => void }) {
  const [pw, setPw] = useState(''); const [pw2, setPw2] = useState('')
  const [err, setErr] = useState(''); const [busy, setBusy] = useState(false)
  async function submit(e: React.FormEvent) {
    e.preventDefault(); setErr('')
    if (pw.length < 8) return setErr('Mínimo 8 caracteres')
    if (pw !== pw2) return setErr('Las contraseñas no coinciden')
    setBusy(true)
    try { await repo.updatePassword(pw); history.replaceState(null, '', location.pathname); onDone() } catch (e) { setErr((e as Error).message) } finally { setBusy(false) }
  }
  return (
    <div className="app">
      <div className="hero"><div className="logo">🔑</div><h1>Crea tu contraseña nueva</h1></div>
      <form className="card" onSubmit={submit}>
        <label className="f">Contraseña nueva</label><input type="password" required minLength={8} autoComplete="new-password" value={pw} onChange={e => setPw(e.target.value)} />
        <label className="f">Repítela</label><input type="password" required minLength={8} autoComplete="new-password" value={pw2} onChange={e => setPw2(e.target.value)} />
        <button className="btn block" disabled={busy}>{busy ? 'Guardando…' : 'Guardar contraseña'}</button>
        {err && <div className="err">{err}</div>}
      </form>
    </div>
  )
}
