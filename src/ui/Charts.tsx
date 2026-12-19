import { useState } from 'react'
import { fmt } from '../lib/finance'
import type { SpendFilter, SpendRow } from '../lib/finance'
import type { Category } from '../lib/types'

/** Barras agrupadas ingresos vs gastos por mes. Un solo eje, colores validados (teal/coral), leyenda + toque para ver valores. */
export function TrendChart({ data }: { data: { label: string; income: number; expense: number }[] }) {
  const [sel, setSel] = useState<number | null>(null)
  const W = 320, H = 150, top = 8, bottom = 22, left = 4
  const max = Math.max(1, ...data.flatMap(d => [d.income, d.expense]))
  const slot = (W - left) / data.length, bw = Math.min(16, slot / 3.2)
  const y = (v: number) => top + (H - top - bottom) * (1 - v / max)
  const bar = (x: number, v: number, color: string, key: string) => {
    const h = Math.max(0, H - bottom - y(v)); if (!h) return null
    const r = Math.min(4, h, bw / 2)
    // Extremo redondeado arriba, base recta en el eje
    return <path key={key} fill={color} d={`M${x},${H - bottom} v${-(h - r)} q0,${-r} ${r},${-r} h${bw - 2 * r} q${r},0 ${r},${r} v${h - r} z`} />
  }
  const d = sel != null ? data[sel] : null
  return (
    <div>
      <div className="legend"><span><i style={{ background: 'var(--teal)' }} />Ingresos</span><span><i style={{ background: 'var(--coral)' }} />Gastos</span></div>
      <svg viewBox={`0 0 ${W} ${H}`} width="100%" role="img" aria-label="Ingresos y gastos de los últimos meses" style={{ display: 'block', touchAction: 'manipulation' }}>
        <line x1={0} x2={W} y1={H - bottom} y2={H - bottom} stroke="var(--line)" />
        {data.map((p, i) => {
          const cx = left + slot * i + slot / 2
          return <g key={i} onClick={() => setSel(sel === i ? null : i)} onMouseEnter={() => setSel(i)} style={{ cursor: 'pointer' }}>
            <rect x={cx - slot / 2} y={0} width={slot} height={H} fill={sel === i ? 'rgba(38,70,83,.05)' : 'transparent'} />
            {bar(cx - bw - 1, p.income, 'var(--teal)', 'i')}
            {bar(cx + 1, p.expense, 'var(--coral)', 'g')}
            <text x={cx} y={H - 6} textAnchor="middle" fontSize="11" fill={sel === i ? 'var(--ink)' : 'var(--muted)'} fontWeight={sel === i ? 700 : 400}>{p.label}</text>
          </g>
        })}
      </svg>
      <div className="muted xs center" style={{ minHeight: 16 }}>
        {d ? <><strong style={{ color: 'var(--ink)' }}>{d.label}</strong> · Ingresos {fmt(d.income)} · Gastos {fmt(d.expense)} · {d.income - d.expense >= 0 ? 'Ahorro' : 'Déficit'} {fmt(Math.abs(d.income - d.expense))}</> : 'Toca un mes para ver los valores'}
      </div>
      <details className="xs" style={{ marginTop: 4 }}><summary className="muted">Ver tabla</summary>
        <table className="tbl"><thead><tr><th>Mes</th><th>Ingresos</th><th>Gastos</th></tr></thead>
          <tbody>{data.map((p, i) => <tr key={i}><td>{p.label}</td><td>{fmt(p.income)}</td><td>{fmt(p.expense)}</td></tr>)}</tbody></table>
      </details>
    </div>
  )
}

/** Barra de avance de presupuesto con estado por ícono + texto (no solo color). */
export function BudgetBar({ spent, budget }: { spent: number; budget: number }) {
  const r = budget ? spent / budget : 0
  const color = r > 1 ? 'var(--red)' : r >= 0.8 ? 'var(--sun)' : 'var(--teal)'
  return <div className="bar" style={{ background: '#f3eadf', height: 8, marginTop: 4 }}><span style={{ width: `${Math.min(100, r * 100)}%`, background: color, borderRadius: 99 }} /></div>
}

/** ¿En qué se gasta más? Barras horizontales por categoría (un solo color, magnitud), valor y % al lado; tocar abre los movimientos. */
export function SpendingChart({ rows, cats, people, filter, setFilter, prevLabel }: {
  rows: SpendRow[]; cats: Category[]; people: { id: string; name: string }[]
  filter: SpendFilter; setFilter: (f: SpendFilter) => void; prevLabel: string | null
}) {
  const [open, setOpen] = useState<string | null>(null)
  const max = Math.max(1, ...rows.map(r => r.total))
  const total = rows.reduce((a, r) => a + r.total, 0)
  const cat = (id: string | null) => cats.find(c => c.id === id)
  const key = (f: SpendFilter) => typeof f === 'string' ? f : f.user
  const top = rows[0]
  // La categoría que más subió frente al periodo anterior (si había datos)
  const up = rows.filter(r => r.prev > 0 && r.total > r.prev).sort((a, b) => (b.total - b.prev) - (a.total - a.prev))[0]
  const shown = rows.slice(0, 8), rest = rows.slice(8)
  const restTotal = rest.reduce((a, r) => a + r.total, 0)
  return (
    <div>
      <div className="chips">
        {([['todo', 'Todo'], ['hogar', '🏠 Hogar']] as const).map(([k, l]) => <button key={k} type="button" className={key(filter) === k ? 'on' : ''} onClick={() => setFilter(k)}>{l}</button>)}
        {people.map(p => <button key={p.id} type="button" className={key(filter) === p.id ? 'on' : ''} onClick={() => setFilter({ user: p.id })}>👤 {p.name}</button>)}
      </div>
      {!rows.length ? <p className="muted center">No hay gastos en este periodo.</p> : <>
        <p style={{ margin: '4px 0 10px' }}>
          💡 <strong>{cat(top.category_id)?.name ?? 'Sin categoría'}</strong> se lleva el <strong>{Math.round(top.share * 100)}%</strong> de los gastos ({fmt(top.total)} de {fmt(total)}).
          {up && prevLabel ? <> Lo que más subió vs {prevLabel}: <strong>{cat(up.category_id)?.name ?? 'Sin categoría'}</strong> (+{fmt(up.total - up.prev)}).</> : null}
        </p>
        {shown.map(r => {
          const k = r.category_id ?? '-', c = cat(r.category_id), isOpen = open === k
          const delta = r.prev > 0 ? (r.total - r.prev) / r.prev : null
          return <div key={k} className="hbar" onClick={() => setOpen(isOpen ? null : k)} role="button" aria-expanded={isOpen}>
            <div className="row" style={{ padding: 0, border: 0 }}>
              <span>{c?.icon ?? '•'} {c?.name ?? 'Sin categoría'} <span className="muted xs">{Math.round(r.share * 100)}%{delta != null ? ` · ${delta >= 0 ? '▲' : '▼'} ${Math.abs(Math.round(delta * 100))}%` : ''}</span></span>
              <strong>{fmt(r.total)}</strong>
            </div>
            <div className="hbar-track"><span style={{ width: `${(r.total / max) * 100}%` }} /></div>
            {isOpen && <div className="hbar-items">{r.items.slice(0, 6).map(t => <div className="row xs" key={t.id}><span>{t.date} · {t.description || c?.name || 'Gasto'}</span><span>{fmt(t.amount)}</span></div>)}
              {r.items.length > 6 && <div className="muted xs">y {r.items.length - 6} más en Movimientos</div>}</div>}
          </div>
        })}
        {rest.length > 0 && <div className="row muted xs"><span>Otras {rest.length} categorías</span><span>{fmt(restTotal)}</span></div>}
      </>}
    </div>
  )
}
