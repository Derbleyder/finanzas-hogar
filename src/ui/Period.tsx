import { periodOf, shiftPeriod } from '../lib/finance'
export function PeriodNav({ periodKey, startDay, set }: { periodKey: string; startDay: number; set: (k: string) => void }) {
  const p = periodOf(+periodKey.slice(0, 4), +periodKey.slice(5, 7), startDay)
  return (
    <div className="period">
      <button aria-label="Periodo anterior" onClick={() => set(shiftPeriod(p, -1, startDay).key)}>‹</button>
      <div className="center"><strong>{p.label}</strong><div className="muted xs">{p.start} → {p.end}</div></div>
      <button aria-label="Periodo siguiente" onClick={() => set(shiftPeriod(p, 1, startDay).key)}>›</button>
    </div>
  )
}
