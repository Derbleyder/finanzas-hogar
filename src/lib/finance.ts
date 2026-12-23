import type { Category, ExpenseUnit, Settlement, IncomeBase, Investment, InvestmentExpense, InvestmentUnit, Member, Transaction, UnitWeight } from './types'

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

// ---------- Ciclos con historial (cambiar el día no reescribe el pasado) ----------
export interface CycleChange { day: number; from: string }
export function nextDay(s: string) {
  const d = new Date(s + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + 1)
  return d.toISOString().slice(0, 10)
}
function settingAt(h: CycleChange[], date: string): CycleChange {
  const sorted = [...h].sort((a, b) => a.from.localeCompare(b.from))
  let cur = sorted[0] ?? { day: 1, from: '0000-01-01' }
  for (const c of sorted) if (c.from <= date) cur = c
  return cur
}
/** Periodo que contiene `date`, respetando el historial de días de inicio. */
export function periodAt(history: CycleChange[], date: string): Period {
  const h = history.length ? history : [{ day: 1, from: '0000-01-01' }]
  const s = settingAt(h, date)
  const base = periodFor(date, s.day)
  let start = base.start < s.from ? s.from : base.start
  let end = base.end
  const next = [...h].sort((a, b) => a.from.localeCompare(b.from)).find(c => c.from > date)
  if (next && next.from <= end) end = prevDay(next.from)
  if (start > date) start = date
  const label = start === base.start && end === base.end ? base.label : `${start.slice(8)}/${start.slice(5, 7)} – ${end.slice(8)}/${end.slice(5, 7)} ${end.slice(0, 4)}`
  return { key: start, start, end, label }
}
export const prevPeriod = (h: CycleChange[], p: Period) => periodAt(h, prevDay(p.start))
export const nextPeriod = (h: CycleChange[], p: Period) => periodAt(h, nextDay(p.end))

// ---------- Reparto proporcional ----------
/** Ingreso básico vigente para un usuario en una fecha (último con effective_from <= fecha). */
export function basicIncomeAt(bases: IncomeBase[], userId: string, date: string): number {
  let best: IncomeBase | null = null
  for (const b of bases) if (b.user_id === userId && b.effective_from <= date && (!best || b.effective_from > best.effective_from)) best = b
  return best ? Number(best.amount) : 0
}
/** Básico que rige el periodo: el vigente al inicio; si se registró después de iniciar, el primero registrado dentro del periodo. */
export function basicForPeriod(bases: IncomeBase[], userId: string, p: Period): number {
  const atStart = basicIncomeAt(bases, userId, p.start)
  if (atStart) return atStart
  const inside = bases.filter(b => b.user_id === userId && b.effective_from > p.start && b.effective_from <= p.end).sort((a, b) => a.effective_from.localeCompare(b.effective_from))[0]
  return inside ? Number(inside.amount) : 0
}
/** Porcentaje que asume cada integrante en el periodo (suma 1). Si a alguien le falta el básico, partes iguales (se avisa en Inicio). */
export function shares(members: Member[], bases: IncomeBase[], p: Period): Record<string, number> {
  const inc = members.map(m => basicForPeriod(bases, m.user_id, p))
  const total = inc.reduce((a, b) => a + b, 0)
  const complete = inc.every(x => x > 0)
  const out: Record<string, number> = {}
  members.forEach((m, i) => { out[m.user_id] = complete && total > 0 ? inc[i] / total : 1 / members.length })
  return out
}

export const round = (n: number) => Math.round(n)

export interface MemberSummary {
  user_id: string; name: string; share: number
  income: number; incomeHogar: number; incomePersonal: number; personal: number; hogarPaid: number; hogarDue: number; investments: number
  balance: number // income - personal - hogarDue - investments  (sobra > 0, falta < 0)
  settlement: number // hogarPaid - hogarDue (positivo: le deben)
}
export interface PeriodSummary {
  period: Period; hogarTotal: number; members: MemberSummary[]
  transfer: { from: string; to: string; amount: number } | null
  hogarIncome: number
  totalIncome: number; totalBalance: number
  byCategory: { category_id: string | null; total: number }[]
}

export function summarize(p: Period, members: Member[], bases: IncomeBase[], txs: Transaction[], invExp: InvestmentExpense[], investments: Investment[], units: InvestmentUnit[] = [], pays: Settlement[] = []): PeriodSummary {
  const pp = pays.filter(x => inPeriod(x.date, p))
  const sh = shares(members, bases, p)
  const t = txs.filter(x => inPeriod(x.date, p))
  const hogar = t.filter(x => x.kind === 'gasto' && x.scope === 'hogar')
  const hogarTotal = hogar.reduce((a, x) => a + Number(x.amount), 0)
  const owner = new Map(investments.map(i => [i.id, i.owner_id]))
  // Partes enteras que suman exactamente el total (el residuo va al de mayor porcentaje)
  // Todo en centavos para que pagos y partes cuadren exactamente
  const totalInt = Math.round(hogarTotal * 100)
  const dues: Record<string, number> = {}
  let assigned = 0
  members.forEach(m => { dues[m.user_id] = Math.floor(totalInt * sh[m.user_id]); assigned += dues[m.user_id] })
  const order = [...members].sort((a, b) => (totalInt * sh[b.user_id] % 1) - (totalInt * sh[a.user_id] % 1) || sh[b.user_id] - sh[a.user_id])
  for (let i = 0; assigned < totalInt && order.length; i = (i + 1) % order.length) { dues[order[i].user_id]++; assigned++ }
  const ms: MemberSummary[] = members.map(m => {
    const mine = t.filter(x => x.user_id === m.user_id)
    const income = mine.filter(x => x.kind === 'ingreso').reduce((a, x) => a + Number(x.amount), 0)
    const incomeHogar = mine.filter(x => x.kind === 'ingreso' && x.scope === 'hogar').reduce((a, x) => a + Number(x.amount), 0)
    const personal = mine.filter(x => x.kind === 'gasto' && x.scope === 'personal').reduce((a, x) => a + Number(x.amount), 0)
    const hogarPaid = mine.filter(x => x.kind === 'gasto' && x.scope === 'hogar').reduce((a, x) => a + Number(x.amount), 0)
    // Flujo neto de inversiones: compras + gastos − ventas netas del periodo
    const investmentsSpent = invExp.filter(e => inPeriod(e.date, p) && owner.get(e.investment_id) === m.user_id).reduce((a, e) => a + Number(e.amount), 0)
      + investments.filter(i => i.owner_id === m.user_id && inPeriod(i.purchase_date, p)).reduce((a, i) => a + Number(i.purchase_cost), 0)
      - investments.filter(i => i.owner_id === m.user_id && i.status === 'vendida' && i.sale_date && inPeriod(i.sale_date, p)).reduce((a, i) => a + Number(i.sale_price ?? 0) - Number(i.sale_costs), 0)
      - units.filter(u => u.status === 'vendida' && u.sale_date && inPeriod(u.sale_date, p) && owner.get(u.investment_id) === m.user_id).reduce((a, u) => a + Number(u.sale_price ?? 0), 0)
    const hogarDue = dues[m.user_id] / 100
    return {
      user_id: m.user_id, name: m.display_name, share: sh[m.user_id], income, incomeHogar, incomePersonal: income - incomeHogar, personal, hogarPaid, hogarDue,
      investments: investmentsSpent, balance: income - personal - hogarDue - investmentsSpent, settlement: Math.round((hogarPaid - hogarDue
        // Pagos entre ustedes: quien paga reduce lo que debe; quien recibe, lo que le deben
        + pp.filter(x => x.from_user === m.user_id).reduce((a, x) => a + Number(x.amount), 0)
        - pp.filter(x => x.to_user === m.user_id).reduce((a, x) => a + Number(x.amount), 0)) * 100) / 100,
    }
  })
  let transfer: PeriodSummary['transfer'] = null
  if (ms.length === 2) {
    const [a, b] = ms
    const st = a.settlement
    if (Math.abs(st) >= 0.01) transfer = st > 0 ? { from: b.user_id, to: a.user_id, amount: st } : { from: a.user_id, to: b.user_id, amount: -st }
  }
  const cats = new Map<string | null, number>()
  for (const x of t) if (x.kind === 'gasto') cats.set(x.category_id, (cats.get(x.category_id) ?? 0) + Number(x.amount))
  return {
    period: p, hogarTotal, members: ms, transfer,
    totalIncome: ms.reduce((a, m) => a + m.income, 0), hogarIncome: ms.reduce((a, m) => a + m.incomeHogar, 0), totalBalance: ms.reduce((a, m) => a + m.balance, 0),
    byCategory: [...cats].map(([category_id, total]) => ({ category_id, total })).sort((a, b) => b.total - a.total),
  }
}

// ---------- Fijos ----------
/** Fecha en que cae un fijo (día del mes) dentro del periodo, o null. Día 31 en febrero → 28/29. */
export function recurringDateIn(day: number, start: string, end: string): string | null {
  const y = +start.slice(0, 4), m = +start.slice(5, 7)
  for (const delta of [0, 1]) {
    const [yy, mm] = addMonths(y, m, delta)
    const d = ymd(yy, mm, day)
    if (d >= start && d <= end) return d
  }
  return null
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
export function investmentStats(inv: Investment, exps: InvestmentExpense[], today: string, partialSales = 0): InvestmentStats {
  const expenses = exps.filter(e => e.investment_id === inv.id).reduce((a, e) => a + Number(e.amount), 0)
  const totalCost = Number(inv.purchase_cost) + expenses
  const end = inv.status === 'vendida' && inv.sale_date ? inv.sale_date : today
  const days = Math.max(0, daysBetween(inv.purchase_date, end))
  if (inv.status !== 'vendida' || inv.sale_price == null) return { expenses, totalCost, days, profit: null, roi: null, monthlyRoi: null }
  const profit = Number(inv.sale_price) + partialSales - Number(inv.sale_costs) - totalCost
  const roi = totalCost > 0 ? profit / totalCost : null
  const monthlyRoi = roi != null && days > 0 ? Math.pow(1 + roi, 30 / days) - 1 : null
  return { expenses, totalCost, days, profit, roi, monthlyRoi }
}

/** Costo de cada animal: su parte de la compra y de los gastos generales del lote + los tratamientos que se le aplicaron (repartidos entre los animales marcados). */
export function unitCosts(inv: Investment, units: InvestmentUnit[], exps: InvestmentExpense[], links: ExpenseUnit[]) {
  const mine = units.filter(u => u.investment_id === inv.id)
  // Nacida en este mismo lote = no se compró. Una cría registrada como inversión aparte sí carga su costo (parto, etc.).
  const bornHere = (u: InvestmentUnit) => !!u.mother_id && units.find(m => m.id === u.mother_id)?.investment_id === inv.id
  const bought = mine.filter(u => !bornHere(u)).length || 1
  const invExps = exps.filter(e => e.investment_id === inv.id)
  const byExp = new Map<string, string[]>()
  for (const l of links) if (invExps.some(e => e.id === l.expense_id)) byExp.set(l.expense_id, [...(byExp.get(l.expense_id) ?? []), l.unit_id])
  const general = invExps.filter(e => !byExp.has(e.id)).reduce((a, e) => a + Number(e.amount), 0)
  // La compra se reparte solo entre los animales comprados (las crías nacieron, no se compraron); los gastos generales entre todos.
  const shareGeneral = mine.length ? general / mine.length : 0
  const out: Record<string, { cost: number; treatments: InvestmentExpense[] }> = {}
  for (const u of mine) out[u.id] = { cost: shareGeneral + (bornHere(u) ? 0 : Number(inv.purchase_cost) / bought), treatments: [] }
  for (const e of invExps) {
    const us = byExp.get(e.id); if (!us) continue
    for (const u of us) if (out[u]) { out[u].cost += Number(e.amount) / us.length; out[u].treatments.push(e) }
  }
  return out
}
/** Crías de un animal (hijas, nietas…), en el mismo lote o como inversión aparte. resultOf da la ganancia de una cría vendida (null si sigue en pie). */
export function offspringOf(unitId: string, units: InvestmentUnit[], resultOf: (k: InvestmentUnit) => number | null) {
  const kids: InvestmentUnit[] = []
  const seen = new Set([unitId]); let front = [unitId]
  for (let d = 0; d < 20 && front.length; d++) {
    const next = units.filter(u => u.mother_id && front.includes(u.mother_id) && !seen.has(u.id))
    next.forEach(u => seen.add(u.id)); kids.push(...next); front = next.map(u => u.id)
  }
  const results = kids.map(resultOf).filter((r): r is number => r != null)
  return { kids, direct: kids.filter(k => k.mother_id === unitId), soldCount: results.length, profit: results.reduce((a, r) => a + r, 0), alive: kids.length - results.length }
}
/** Ingresos por ventas individuales de animales. */
export const unitSales = (inv: Investment, units: InvestmentUnit[]) =>
  units.filter(u => u.investment_id === inv.id && u.status === 'vendida').reduce((a, u) => a + Number(u.sale_price ?? 0), 0)

// ---------- Presupuestos, tendencia, pesajes y recordatorios ----------
/** Avance de cada categoría frente a su presupuesto mensual (las que tienen presupuesto o gasto). */
export function budgetRows(byCategory: { category_id: string | null; total: number }[], categories: Category[]) {
  const spent = new Map(byCategory.map(c => [c.category_id, c.total]))
  const rows = categories.filter(c => c.kind === 'gasto' && (Number(c.monthly_budget) > 0 || spent.get(c.id)))
    .map(c => { const b = Number(c.monthly_budget) || 0, x = spent.get(c.id) ?? 0; return { cat: c, spent: x, budget: b, ratio: b ? x / b : null } })
  const none = spent.get(null); if (none) rows.push({ cat: { id: '', name: 'Sin categoría', kind: 'gasto', default_scope: 'personal', icon: '•' }, spent: none, budget: 0, ratio: null })
  return rows.sort((a, b) => (b.ratio ?? -1) - (a.ratio ?? -1) || b.spent - a.spent)
}
export const budgetLevel = (r: number | null) => r == null ? 'none' : r > 1 ? 'over' : r >= 0.8 ? 'near' : 'ok'

/** Ingresos y gastos (hogar + personales) de los últimos n periodos, del más antiguo al actual. */
export function trend(history: CycleChange[], current: Period, txs: Transaction[], n = 6) {
  const ps: Period[] = [current]
  for (let i = 1; i < n; i++) ps.unshift(prevPeriod(history, ps[0]))
  return ps.map(p => {
    const t = txs.filter(x => inPeriod(x.date, p))
    const [y, m] = p.start.split('-').map(Number)
    return { period: p, label: MESES[m - 1] + (m === 1 ? ` ${String(y).slice(2)}` : ''),
      income: t.filter(x => x.kind === 'ingreso').reduce((a, x) => a + Number(x.amount), 0),
      expense: t.filter(x => x.kind === 'gasto').reduce((a, x) => a + Number(x.amount), 0) }
  })
}

/** Pesajes de un animal: último peso y ganancia diaria (total desde el primer pesaje y la más reciente). */
export function weightStats(unitId: string, weights: UnitWeight[]) {
  const w = weights.filter(x => x.unit_id === unitId).sort((a, b) => a.date.localeCompare(b.date))
  if (!w.length) return null
  const first = w[0], last = w[w.length - 1], prev = w[w.length - 2]
  const adg = (a: UnitWeight, b: UnitWeight) => { const d = daysBetween(a.date, b.date); return d > 0 ? (Number(b.kg) - Number(a.kg)) / d : null }
  return { list: w, last: Number(last.kg), lastDate: last.date, gained: Number(last.kg) - Number(first.kg), adgTotal: w.length > 1 ? adg(first, last) : null, adgRecent: prev ? adg(prev, last) : null }
}

/** Próximas aplicaciones pendientes (vencidas primero). */
export function upcoming(exps: InvestmentExpense[], today: string, withinDays = 45) {
  return exps.filter(e => e.next_due && !e.next_done && daysBetween(today, e.next_due) <= withinDays)
    .map(e => ({ e, days: daysBetween(today, e.next_due!) })).sort((a, b) => a.days - b.days)
}

export const fmt = (n: number) => '$' + Math.round(n).toLocaleString('es-CO')
export const pct = (n: number) => (n * 100).toFixed(1).replace('.0', '') + '%'

// ---------- ¿En qué se gasta más? ----------
/** Gastos compartidos del hogar, o los personales de una persona. Nunca se mezclan. */
export type SpendFilter = 'hogar' | { user: string }
export interface SpendRow { category_id: string | null; total: number; prev: number; share: number; items: Transaction[] }
/** Gastos del periodo agrupados por categoría (mayor primero), con el total del periodo anterior para comparar. */
export function spendingBreakdown(txs: Transaction[], p: Period, prev: Period | null, f: SpendFilter): SpendRow[] {
  const ok = (t: Transaction) => t.kind === 'gasto' && (f === 'hogar' ? t.scope === 'hogar' : t.scope === 'personal' && t.user_id === f.user)
  const cur = txs.filter(t => ok(t) && inPeriod(t.date, p))
  const before = prev ? txs.filter(t => ok(t) && inPeriod(t.date, prev)) : []
  const total = cur.reduce((a, t) => a + Number(t.amount), 0)
  const by = new Map<string | null, Transaction[]>()
  for (const t of cur) by.set(t.category_id, [...(by.get(t.category_id) ?? []), t])
  return [...by].map(([category_id, items]) => {
    const sum = items.reduce((a, t) => a + Number(t.amount), 0)
    return { category_id, total: sum, share: total ? sum / total : 0, items: [...items].sort((a, b) => Number(b.amount) - Number(a.amount)),
      prev: before.filter(t => t.category_id === category_id).reduce((a, t) => a + Number(t.amount), 0) }
  }).sort((a, b) => b.total - a.total)
}
