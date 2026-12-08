import type { CycleChange, Period } from '../lib/finance'
import { nextPeriod, periodAt, prevPeriod } from '../lib/finance'

export const currentPeriod = (h: CycleChange[], anchor: string): Period => periodAt(h, anchor)

export function PeriodNav({ period, history, set }: { period: Period; history: CycleChange[]; set: (anchor: string) => void }) {
  return (
    <div className="period">
      <button aria-label="Periodo anterior" onClick={() => set(prevPeriod(history, period).start)}>‹</button>
      <div className="center"><strong>{period.label}</strong><div className="muted xs">{period.start} → {period.end}</div></div>
      <button aria-label="Periodo siguiente" onClick={() => set(nextPeriod(history, period).start)}>›</button>
    </div>
  )
}
