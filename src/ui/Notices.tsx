import { useEffect, useRef, useState } from 'react'
import type { Snapshot } from '../lib/types'
import { fmt } from '../lib/finance'

const key = (u: string) => `visto-${u}`

/** Movimientos que registró la pareja y que este usuario aún no ha visto. */
export function useNotices(snap: Snapshot, userId: string) {
  const [seen, setSeen] = useState<string>(() => {
    const v = localStorage.getItem(key(userId))
    if (v) return v
    const now = new Date().toISOString(); localStorage.setItem(key(userId), now); return now
  })
  const items = snap.transactions.filter(t => t.created_by && t.created_by !== userId && t.created_at && t.created_at > seen)
  const markSeen = () => { const now = new Date().toISOString(); localStorage.setItem(key(userId), now); setSeen(now) }

  // Notificación del sistema si la app está en segundo plano y llega algo nuevo
  const prev = useRef(items.length)
  useEffect(() => {
    if (items.length > prev.current && document.hidden && 'Notification' in window && Notification.permission === 'granted') {
      const t = items[0]
      const who = snap.members.find(m => m.user_id === t.created_by)?.display_name ?? 'Tu pareja'
      const cat = snap.categories.find(c => c.id === t.category_id)?.name ?? t.description ?? 'Movimiento'
      const body = `${cat}: ${fmt(t.amount)}${t.scope === 'hogar' && t.kind === 'gasto' ? ' (hogar)' : ''}`
      navigator.serviceWorker?.ready.then(r => r.showNotification(`${who} registró un movimiento`, { body, icon: 'icon-192.png', tag: t.id })).catch(() => {})
    }
    prev.current = items.length
  }, [items.length]) // eslint-disable-line
  return { items, markSeen }
}

export function NoticeBanner({ snap, items, markSeen }: { snap: Snapshot; items: Snapshot['transactions']; markSeen: () => void }) {
  if (!items.length) return null
  const name = (id?: string) => snap.members.find(m => m.user_id === id)?.display_name ?? 'Tu pareja'
  const cat = (id: string | null) => snap.categories.find(c => c.id === id)
  return (
    <div className="card" style={{ background: 'var(--sun-soft)', borderColor: '#f6d3ae' }}>
      <div className="row"><strong>🔔 {items.length === 1 ? 'Nuevo movimiento' : `${items.length} movimientos nuevos`}</strong><button className="btn secondary" style={{ padding: '6px 12px' }} onClick={markSeen}>Visto</button></div>
      {items.slice(0, 5).map(t => (
        <div className="row xs" key={t.id}><span>{name(t.created_by)}: {cat(t.category_id)?.icon} {t.description || cat(t.category_id)?.name} · <span className={'chip ' + (t.kind === 'ingreso' ? 'ingreso' : t.scope)}>{t.kind === 'ingreso' ? 'Ingreso' : t.scope === 'hogar' ? 'Hogar' : 'Personal'}</span></span><strong>{fmt(t.amount)}</strong></div>
      ))}
    </div>
  )
}
