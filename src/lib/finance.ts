import type { IncomeBase, Investment, InvestmentExpense, Member, Transaction } from './types'

// ---------- Fechas (siempre como 'YYYY-MM-DD', sin zonas horarias) ----------
export const pad = (n: number) => String(n).padStart(2, '0')
export const ymd = (y: number, m: number, d: number) => {
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate() // m es 1-12
  return `${y}-${pad(m)}-${pad(Math.min(d, last))}`
}
export function addMonths(y: number, m: number, delta: number): [number, number] {
  const t = y * 12 + (m - 1) + delta
  return [Math.floor(t / 12), (t % 12) + 1]
}
export function todayStr(d = new Date()) { return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}` }

export interface Period { key: string; start: string; end: string; label: string }
const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic']

/** Periodo identificado por año/mes de inicio. Empieza el día `startDay` y termina el día anterior del mes siguiente. */
export function periodOf(y: number, m: number, startDay: number): Period {
  const start = ymd(y, m, startDay)
  const [ny, nm] = addMonths(y, m, 1)
  const nextStart = ymd(ny, nm, startDay)
  const end = prevDay(nextStart)
  const label = startDay === 1 ? `${MESES[m - 1]} ${y}` : `${startDay} ${MESES[m - 1]} – ${Number(end.slice(8))} ${MESES[nm - 1]} ${ny}`
  return { key: `${y}-${pad(m)}`, start, end, label }
}
export function prevDay(s: string) {
  const d = new Date(s + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() - 1)
  return d.toISOString().slice(0, 10)
}
/** Periodo que contiene la fecha dada. */
export function periodFor(date: string, startDay: number): Period {
  const y = +date.slice(0, 4), m = +date.slice(5, 7)
  const p = periodOf(y, m, startDay)
  if (date >= p.start) return p
  const [py, pm] = addMonths(y, m, -1)
  return periodOf(py, pm, startDay)
}
export function shiftPeriod(p: Period, delta: number, startDay: number): Period {
  const [y, m] = addMonths(+p.key.slice(0, 4), +p.key.slice(5, 7), delta)
  return periodOf(y, m, startDay)
}
export const inPeriod = (date: string, p: Period) => date >= p.start && date <= p.end

// ---------- Reparto proporcional ----------
/** Ingreso básico vigente para un usuario en una fecha (último con effective_from <= fecha). */
export function basicIncomeAt(bases: IncomeBase[], userId: string, date: string): number {
  let best: IncomeBase | null = null
  for (const b of bases) if (b.user_id === userId && b.effective_from <= date && (!best || b.effective_from > best.effective_from)) best = b
  return best ? Number(best.amount) : 0
}
/** Porcentaje que asume cada integrante en el periodo (suma 1). Si nadie tiene básico, partes iguales. */
export function shares(members: Member[], bases: IncomeBase[], p: Period): Record<string, number> {
  const inc = members.map(m => basicIncomeAt(bases, m.user_id, p.start))
  const total = inc.reduce((a, b) => a + b, 0)
  const out: Record<string, number> = {}
  members.forEach((m, i) => { out[m.user_id] = total > 0 ? inc[i] / total : 1 / members.length })
  return out
}

export const round = (n: number) => Math.round(n)

export interface MemberSummary {
  user_id: string; name: string; share: number
  income: number; personal: number; hogarPaid: number; hogarDue: number; investments: number
  balance: number // income - personal - hogarDue - investments  (sobra > 0, falta < 0)
  settlement: number // hogarPaid - hogarDue (positivo: le deben)
}
export interface PeriodSummary {
  period: Period; hogarTotal: number; members: MemberSummary[]
  transfer: { from: string; to: string; amount: number } | null
  totalIncome: number; totalBalance: number
  byCategory: { category_id: string | null; total: number }[]
}

export function summarize(p: Period, members: Member[], bases: IncomeBase[], txs: Transaction[], invExp: InvestmentExpense[], investments: Investment[]): PeriodSummary {
  const sh = shares(members, bases, p)
  const t = txs.filter(x => inPeriod(x.date, p))
  const hogar = t.filter(x => x.kind === 'gasto' && x.scope === 'hogar')
  const hogarTotal = hogar.reduce((a, x) => a + Number(x.amount), 0)
  const owner = new Map(investments.map(i => [i.id, i.owner_id]))
  const ms: MemberSummary[] = members.map(m => {
    const mine = t.filter(x => x.user_id === m.user_id)
    const income = mine.filter(x => x.kind === 'ingreso').reduce((a, x) => a + Number(x.amount), 0)
    const personal = mine.filter(x => x.kind === 'gasto' && x.scope === 'personal').reduce((a, x) => a + Number(x.amount), 0)
    const hogarPaid = mine.filter(x => x.kind === 'gasto' && x.scope === 'hogar').reduce((a, x) => a + Number(x.amount), 0)
    const investmentsSpent = invExp.filter(e => inPeriod(e.date, p) && owner.get(e.investment_id) === m.user_id).reduce((a, e) => a + Number(e.amount), 0)
    const hogarDue = round(hogarTotal * sh[m.user_id])
    return {
      user_id: m.user_id, name: m.display_name, share: sh[m.user_id], income, personal, hogarPaid, hogarDue,
      investments: investmentsSpent, balance: income - personal - hogarDue - investmentsSpent, settlement: hogarPaid - hogarDue,
    }
  })
  let transfer: PeriodSummary['transfer'] = null
  if (ms.length === 2) {
    const [a, b] = ms
    if (Math.abs(a.settlement) >= 1) transfer = a.settlement > 0 ? { from: b.user_id, to: a.user_id, amount: a.settlement } : { from: a.user_id, to: b.user_id, amount: -a.settlement }
  }
  const cats = new Map<string | null, number>()
  for (const x of t) if (x.kind === 'gasto') cats.set(x.category_id, (cats.get(x.category_id) ?? 0) + Number(x.amount))
  return {
    period: p, hogarTotal, members: ms, transfer,
    totalIncome: ms.reduce((a, m) => a + m.income, 0), totalBalance: ms.reduce((a, m) => a + m.balance, 0),
    byCategory: [...cats].map(([category_id, total]) => ({ category_id, total })).sort((a, b) => b.total - a.total),
  }
}

// ---------- Fechas de pago ----------
/** Próximas fechas de pago dentro del periodo según frecuencia y días. */
export function payDatesIn(m: Member, p: Period): string[] {
  const days = m.pay_frequency === 'mensual' ? m.pay_days.slice(0, 1) : m.pay_days.slice(0, 2)
  const out: string[] = []
  const y = +p.key.slice(0, 4), mo = +p.key.slice(5, 7)
  for (const delta of [0, 1]) {
    const [yy, mm] = addMonths(y, mo, delta)
    for (const d of days) { const s = ymd(yy, mm, d); if (inPeriod(s, p)) out.push(s) }
  }
  return [...new Set(out)].sort()
}

// ---------- Inversiones ----------
export interface InvestmentStats { expenses: number; totalCost: number; days: number; profit: number | null; roi: number | null; monthlyRoi: number | null }
export function daysBetween(a: string, b: string) { return Math.round((Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / 86400000) }
export function investmentStats(inv: Investment, exps: InvestmentExpense[], today: string): InvestmentStats {
  const expenses = exps.filter(e => e.investment_id === inv.id).reduce((a, e) => a + Number(e.amount), 0)
  const totalCost = Number(inv.purchase_cost) + expenses
  const end = inv.status === 'vendida' && inv.sale_date ? inv.sale_date : today
  const days = Math.max(0, daysBetween(inv.purchase_date, end))
  if (inv.status !== 'vendida' || inv.sale_price == null) return { expenses, totalCost, days, profit: null, roi: null, monthlyRoi: null }
  const profit = Number(inv.sale_price) - Number(inv.sale_costs) - totalCost
  const roi = totalCost > 0 ? profit / totalCost : null
  const monthlyRoi = roi != null && days > 0 ? Math.pow(1 + roi, 30 / days) - 1 : null
  return { expenses, totalCost, days, profit, roi, monthlyRoi }
}

export const fmt = (n: number) => '$' + Math.round(n).toLocaleString('es-CO')
export const pct = (n: number) => (n * 100).toFixed(1).replace('.0', '') + '%'
