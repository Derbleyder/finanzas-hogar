import { useEffect, useState } from 'react'
import { loadBg } from '../lib/background'

/** Foto de fondo detrás de la app, con un velo del color de fondo para que todo se lea bien. */
export function Background() {
  const [s, setS] = useState(loadBg)
  // Una foto distinta en cada apertura
  const [i] = useState(() => Math.floor(Math.random() * 1000))
  useEffect(() => { const f = () => setS(loadBg()); window.addEventListener('fondo-cambio', f); return () => window.removeEventListener('fondo-cambio', f) }, [])
  if (!s.photos.length) return null
  const src = s.photos[i % s.photos.length]
  return <div className="bgphoto" aria-hidden="true" style={{ backgroundImage: `url("${src}")` }}><div style={{ position: 'absolute', inset: 0, background: 'var(--bg)', opacity: s.veil }} /></div>
}
