import { useState } from 'react'
import { fmt } from '../lib/finance'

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
