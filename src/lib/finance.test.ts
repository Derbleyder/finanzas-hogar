import { describe, expect, it } from 'vitest'
import { basicIncomeAt, investmentStats, payDatesIn, periodFor, periodOf, shares, shiftPeriod, summarize } from './finance'
import type { IncomeBase, Investment, Member, Transaction } from './types'

const A = 'a', B = 'b'
const members: Member[] = [
  { household_id: 'h', user_id: A, display_name: 'Andrés', pay_frequency: 'mensual', pay_days: [30] },
  { household_id: 'h', user_id: B, display_name: 'Ella', pay_frequency: 'quincenal', pay_days: [15, 30] },
]
const bases: IncomeBase[] = [
  { id: '1', user_id: A, amount: 7_000_000, effective_from: '2026-01-01' },
  { id: '2', user_id: B, amount: 3_000_000, effective_from: '2026-01-01' },
  { id: '3', user_id: B, amount: 4_666_667, effective_from: '2026-12-01' },
]
let n = 0
const tx = (p: Partial<Transaction>): Transaction => ({ id: String(n++), kind: 'gasto', scope: 'hogar', category_id: null, amount: 0, date: '2026-11-10', user_id: A, description: null, is_basic_income: false, ...p })

describe('periodos', () => {
  it('mes calendario', () => { expect(periodOf(2026, 2, 1)).toMatchObject({ start: '2026-02-01', end: '2026-02-28' }) })
  it('ciclo desde el 25', () => {
    expect(periodOf(2026, 11, 25)).toMatchObject({ start: '2026-11-25', end: '2026-12-24' })
    expect(periodFor('2026-12-03', 25).key).toBe('2026-11')
    expect(periodFor('2026-12-25', 25).key).toBe('2026-12')
  })
  it('cruza el año', () => { expect(shiftPeriod(periodOf(2026, 12, 1), 1, 1).key).toBe('2027-01'); expect(periodOf(2026, 12, 15).end).toBe('2027-01-14') })
  it('día 30 en febrero', () => { const p = periodOf(2027, 2, 1); expect(payDatesIn(members[0], p)).toEqual(['2027-02-28']) })
  it('quincenal 15 y 30', () => { expect(payDatesIn(members[1], periodOf(2026, 11, 1))).toEqual(['2026-11-15', '2026-11-30']) })
})

describe('reparto por ingreso básico', () => {
  it('70/30', () => { const s = shares(members, bases, periodOf(2026, 11, 1)); expect(s[A]).toBeCloseTo(0.7); expect(s[B]).toBeCloseTo(0.3) })
  it('cambia cuando sube el básico y respeta el historial', () => {
    expect(shares(members, bases, periodOf(2026, 12, 1))[A]).toBeCloseTo(0.6, 3)
    expect(shares(members, bases, periodOf(2026, 11, 1))[A]).toBeCloseTo(0.7)
    expect(basicIncomeAt(bases, B, '2026-11-30')).toBe(3_000_000)
  })
  it('sin básicos: mitad y mitad', () => { const s = shares(members, [], periodOf(2026, 11, 1)); expect(s[A]).toBe(0.5) })
})

describe('resumen del periodo', () => {
  const txs = [
    tx({ amount: 200_000, user_id: A, date: '2026-11-05' }), // luz pagada por él
    tx({ amount: 800_000, user_id: B, date: '2026-11-07' }), // arriendo pagado por ella
    tx({ amount: 100_000, scope: 'personal', user_id: B }),
    tx({ kind: 'ingreso', scope: 'personal', amount: 7_000_000, user_id: A }),
    tx({ kind: 'ingreso', scope: 'personal', amount: 3_000_000, user_id: B }),
    tx({ amount: 999_999, user_id: A, date: '2026-10-31' }), // otro periodo
  ]
  const s = summarize(periodOf(2026, 11, 1), members, bases, txs, [], [])
  it('total hogar y partes', () => {
    expect(s.hogarTotal).toBe(1_000_000)
    expect(s.members[0].hogarDue).toBe(700_000); expect(s.members[1].hogarDue).toBe(300_000)
  })
  it('quién le debe a quién', () => { expect(s.transfer).toEqual({ from: A, to: B, amount: 500_000 }) })
  it('sobrante por persona', () => {
    expect(s.members[0].balance).toBe(6_300_000)
    expect(s.members[1].balance).toBe(2_600_000)
    expect(s.totalBalance).toBe(8_900_000)
  })
  it('incluye gastos de inversiones del dueño', () => {
    const inv: Investment = { id: 'i', owner_id: A, type: 'ganado', name: 'Lote', details: {}, purchase_cost: 1, purchase_date: '2026-01-01', status: 'activa', sale_price: null, sale_costs: 0, sale_date: null, notes: null }
    const s2 = summarize(periodOf(2026, 11, 1), members, bases, txs, [{ id: 'e', investment_id: 'i', date: '2026-11-20', concept: 'Vacuna', amount: 50_000 }], [inv])
    expect(s2.members[0].investments).toBe(50_000); expect(s2.members[0].balance).toBe(6_250_000)
  })
})

describe('inversiones', () => {
  const base: Investment = { id: 'v', owner_id: A, type: 'vehiculo', name: 'Kia', details: {}, purchase_cost: 23_675_000, purchase_date: '2026-06-15', status: 'activa', sale_price: null, sale_costs: 0, sale_date: null, notes: null }
  const exps = [{ id: '1', investment_id: 'v', date: '2026-06-20', concept: 'Pintura', amount: 13_706_344 }]
  it('activa: costo total y días', () => {
    const s = investmentStats(base, exps, '2026-12-08')
    expect(s.totalCost).toBe(37_381_344); expect(s.days).toBe(176); expect(s.profit).toBeNull()
  })
  it('vendida: ganancia y ROI mensual', () => {
    const s = investmentStats({ ...base, status: 'vendida', sale_price: 40_000_000, sale_costs: 500_000, sale_date: '2026-12-15' }, exps, '2026-12-20')
    expect(s.profit).toBe(2_118_656)
    expect(s.monthlyRoi!).toBeGreaterThan(0)
  })
})

describe('revisión Codex: redondeo, ciclos e inversiones', () => {
  it('las partes suman exactamente el gasto (sin crear ni perder plata)', () => {
    const half: IncomeBase[] = [{ id: 'x', user_id: A, amount: 1, effective_from: '2026-01-01' }, { id: 'y', user_id: B, amount: 1, effective_from: '2026-01-01' }]
    for (const amt of [1, 3, 101, 333_333, 1_000_001]) {
      const s = summarize(periodOf(2026, 11, 1), members, half, [tx({ amount: amt, date: '2026-11-02' })], [], [])
      expect(s.members[0].hogarDue + s.members[1].hogarDue).toBe(amt)
      expect(s.members[0].settlement + s.members[1].settlement).toBe(0)
    }
    const s3 = summarize(periodOf(2026, 11, 1), members, bases, [tx({ amount: 100_001, date: '2026-11-02' })], [], [])
    expect(s3.members[0].hogarDue + s3.members[1].hogarDue).toBe(100_001)
  })
  it('cambiar el día de inicio no reescribe periodos pasados', async () => {
    const { periodAt, prevPeriod, nextPeriod } = await import('./finance')
    const h = [{ day: 1, from: '2000-01-01' }, { day: 25, from: '2026-12-25' }]
    expect(periodAt(h, '2026-11-15')).toMatchObject({ start: '2026-11-01', end: '2026-11-30' })
    const dic = periodAt(h, '2026-12-10')
    expect(dic).toMatchObject({ start: '2026-12-01', end: '2026-12-24' })
    const nuevo = nextPeriod(h, dic)
    expect(nuevo).toMatchObject({ start: '2026-12-25', end: '2027-01-24' })
    expect(prevPeriod(h, nuevo).start).toBe('2026-12-01')
    expect(nextPeriod(h, nuevo).start).toBe('2027-01-25')
  })
  it('compra y venta de inversiones cuentan en el flujo del periodo', () => {
    const inv: Investment = { id: 'i', owner_id: A, type: 'ganado', name: 'Lote', details: {}, purchase_cost: 1_000_000, purchase_date: '2026-11-03', status: 'vendida', sale_price: 1_500_000, sale_costs: 100_000, sale_date: '2026-11-20', notes: null }
    const s = summarize(periodOf(2026, 11, 1), members, bases, [], [{ id: 'e', investment_id: 'i', date: '2026-11-10', concept: 'x', amount: 50_000 }], [inv])
    expect(s.members[0].investments).toBe(1_000_000 + 50_000 - 1_400_000)
  })
})

describe('revisión Codex 2: centavos', () => {
  it('liquidación suma cero con centavos', () => {
    const s = summarize(periodOf(2026, 11, 1), members, bases, [tx({ amount: 100.49, date: '2026-11-02' })], [], [])
    expect(s.members[0].hogarDue + s.members[1].hogarDue).toBeCloseTo(100.49, 2)
    expect(s.members[0].settlement + s.members[1].settlement).toBeCloseTo(0, 2)
  })
})

import { offspringOf, unitCosts, unitSales } from './finance'
import type { InvestmentUnit } from './types'
describe('animales', () => {
  const inv = { id: 'g', owner_id: A, type: 'ganado', name: 'Lote', details: {}, purchase_cost: 10_000_000, purchase_date: '2026-01-01', status: 'activa', sale_price: null, sale_costs: 0, sale_date: null, notes: null } as unknown as Investment
  const units: InvestmentUnit[] = Array.from({ length: 10 }, (_, i) => ({ id: 'u' + i, investment_id: 'g', label: 'Vaca ' + (i + 1), notes: null, status: 'activa', sale_price: null, sale_date: null }))
  const exps = [
    { id: 'e1', investment_id: 'g', date: '2026-02-01', concept: 'Pasto', amount: 1_000_000 },
    { id: 'e2', investment_id: 'g', date: '2026-02-02', concept: 'Vitamina', amount: 50_000 },
    { id: 'e3', investment_id: 'g', date: '2026-02-03', concept: 'Vacuna', amount: 90_000 },
  ]
  const links = [{ expense_id: 'e2', unit_id: 'u0' }, ...['u1', 'u2', 'u3'].map(u => ({ expense_id: 'e3', unit_id: u }))]
  it('una vaca vitaminada y varias vacunadas', () => {
    const c = unitCosts(inv, units, exps, links)
    expect(c.u0.cost).toBe(1_100_000 + 50_000)
    expect(c.u1.cost).toBe(1_100_000 + 30_000)
    expect(c.u9.cost).toBe(1_100_000)
    expect(c.u0.treatments.map(t => t.concept)).toEqual(['Vitamina'])
    const total = Object.values(c).reduce((a, x) => a + x.cost, 0)
    expect(total).toBeCloseTo(10_000_000 + 1_140_000)
  })
  it('ventas individuales', () => {
    const us = units.map((u, i) => i < 2 ? { ...u, status: 'vendida' as const, sale_price: 2_000_000 } : u)
    expect(unitSales(inv, us)).toBe(4_000_000)
  })
  it('crías: no reparten la compra y suman a la madre', () => {
    const blanca = units[0]
    const us: InvestmentUnit[] = [...units,
      { ...blanca, id: 'c1', label: 'Tapete', mother_id: 'u0', status: 'vendida', sale_price: 900_000, sale_date: '2026-12-01' },
      { ...blanca, id: 'c2', label: 'Carmen', mother_id: 'u0' },
      { ...blanca, id: 'n1', label: 'Nieta', mother_id: 'c2' }]
    const c = unitCosts(inv, us, [exps[0]], [])
    expect(c.u0.cost).toBeCloseTo(1_000_000 + 1_000_000 / 13)
    expect(c.c1.cost).toBeCloseTo(1_000_000 / 13)
    const o = offspringOf('u0', us, k => k.status === 'vendida' ? Number(k.sale_price) - c[k.id].cost : null)
    expect(o.direct.map(k => k.label)).toEqual(['Tapete', 'Carmen'])
    expect(o.kids).toHaveLength(3)
    expect(o.soldCount).toBe(1)
    expect(o.profit).toBeCloseTo(900_000 - 1_000_000 / 13)
    expect(o.alive).toBe(2)
  })
  it('cría registrada como inversión aparte carga su costo de parto', () => {
    const cria = { ...inv, id: 'g2', purchase_cost: 150_000 }
    const us: InvestmentUnit[] = [...units, { ...units[0], id: 'k', investment_id: 'g2', label: 'Tapete', mother_id: 'u0' }]
    expect(unitCosts(cria, us, [], []).k.cost).toBe(150_000)
    expect(unitCosts(inv, us, [], []).u0.cost).toBe(1_000_000)
  })
})

import { budgetLevel, budgetRows, trend, upcoming, weightStats } from './finance'
describe('mejoras', () => {
  it('presupuestos: excedido, cerca y sin presupuesto', () => {
    const cats = [
      { id: 'm', name: 'Mercado', kind: 'gasto', default_scope: 'hogar', icon: '🛒', monthly_budget: 1_000_000 },
      { id: 'r', name: 'Restaurantes', kind: 'gasto', default_scope: 'personal', icon: '🍽', monthly_budget: 200_000 },
      { id: 'l', name: 'Luz', kind: 'gasto', default_scope: 'hogar', icon: '💡', monthly_budget: null },
      { id: 's', name: 'Salario', kind: 'ingreso', default_scope: 'personal', icon: '💼', monthly_budget: 5 },
    ] as const
    const rows = budgetRows([{ category_id: 'm', total: 850_000 }, { category_id: 'r', total: 260_000 }, { category_id: 'l', total: 90_000 }], [...cats])
    expect(rows.map(r => [r.cat.id, budgetLevel(r.ratio)])).toEqual([['r', 'over'], ['m', 'near'], ['l', 'none']])
    expect(budgetLevel(0.5)).toBe('ok')
  })
  it('tendencia de 6 periodos', () => {
    const t = trend([{ day: 1, from: '2000-01-01' }], periodFor('2026-12-10', 1), [
      tx({ kind: 'ingreso', amount: 100, date: '2026-12-01' }), tx({ amount: 40, date: '2026-12-05' }), tx({ amount: 10, date: '2026-07-05' }), tx({ amount: 99, date: '2026-06-30' })])
    expect(t.map(x => x.label)).toEqual(['jul', 'ago', 'sep', 'oct', 'nov', 'dic'])
    expect(t[5]).toMatchObject({ income: 100, expense: 40 }); expect(t[0].expense).toBe(10)
  })
  it('pesajes y ganancia diaria', () => {
    const w = weightStats('v', [{ id: '1', unit_id: 'v', date: '2026-10-01', kg: 300 }, { id: '3', unit_id: 'v', date: '2026-12-01', kg: 345 }, { id: '2', unit_id: 'v', date: '2026-11-01', kg: 320 }, { id: '4', unit_id: 'x', date: '2026-11-01', kg: 1 }])!
    expect(w.last).toBe(345); expect(w.gained).toBe(45)
    expect(w.adgTotal).toBeCloseTo(45 / 61); expect(w.adgRecent).toBeCloseTo(25 / 30)
    expect(weightStats('nada', [])).toBeNull()
  })
  it('próximas aplicaciones', () => {
    const e = (id: string, next_due: string | null, next_done = false) => ({ id, investment_id: 'g', date: '2026-01-01', concept: id, amount: 0, next_due, next_done })
    const u = upcoming([e('a', '2026-12-20'), e('b', '2026-12-01'), e('c', '2027-06-01'), e('d', '2026-12-12', true), e('f', null)], '2026-12-11', 45)
    expect(u.map(x => [x.e.id, x.days])).toEqual([['b', -10], ['a', 9]])
  })
})

import { basicForPeriod } from './finance'
describe('reparto con básico registrado a mitad de periodo', () => {
  const p = periodFor('2026-12-18', 1)
  const ms = members
  it('básico registrado hoy rige el periodo actual', () => {
    const bs = [{ id: 'x', user_id: A, amount: 7_000_000, effective_from: '2026-12-18' }, { id: 'y', user_id: B, amount: 3_000_000, effective_from: '2026-12-18' }]
    expect(basicForPeriod(bs, A, p)).toBe(7_000_000)
    expect(shares(ms, bs, p)[A]).toBeCloseTo(0.7)
  })
  it('si a uno le falta el básico, 50/50 (no 100/0)', () => {
    expect(shares(ms, [{ id: 'x', user_id: A, amount: 7_000_000, effective_from: '2026-12-01' }], p)[A]).toBe(0.5)
  })
})


describe('pagos entre la pareja', () => {
  it('ella paga su parte del arriendo y quedan a mano, sin sumar gasto', () => {
    const p = periodFor('2026-12-10', 1)
    const bs = [{ id: '1', user_id: A, amount: 7_000_000, effective_from: '2026-01-01' }, { id: '2', user_id: B, amount: 3_000_000, effective_from: '2026-01-01' }]
    const txs = [tx({ amount: 1_500_000, date: '2026-12-02', user_id: A })]
    const before = summarize(p, members, bs, txs, [], [])
    expect(before.transfer).toEqual({ from: B, to: A, amount: 450_000 })
    const after = summarize(p, members, bs, txs, [], [], [], [{ id: 's', from_user: B, to_user: A, amount: 450_000, date: '2026-12-05', note: null }])
    expect(after.transfer).toBeNull()
    expect(after.hogarTotal).toBe(1_500_000)
    const partial = summarize(p, members, bs, txs, [], [], [], [{ id: 's', from_user: B, to_user: A, amount: 200_000, date: '2026-12-05', note: null }])
    expect(partial.transfer).toEqual({ from: B, to: A, amount: 250_000 })
  })
})

describe('¿en qué se gasta más?', () => {
  it('agrupa por categoría, ordena, calcula % y compara con el periodo anterior', async () => {
    const { spendingBreakdown, periodOf } = await import('./finance')
    const p = periodOf(2026, 12, 1), prev = periodOf(2026, 11, 1)
    const tx = (id: string, cat: string, amount: number, date: string, scope: 'hogar' | 'personal' = 'hogar', user_id = 'a') =>
      ({ id, kind: 'gasto' as const, scope, category_id: cat, amount, date, user_id, description: null, is_basic_income: false })
    const txs = [tx('1', 'arr', 1500000, '2026-12-02'), tx('2', 'mer', 300000, '2026-12-05'), tx('3', 'mer', 200000, '2026-12-20'), tx('4', 'mer', 400000, '2026-11-10'),
      tx('5', 'gym', 100000, '2026-12-03', 'personal', 'b'), { ...tx('6', 'sal', 9000000, '2026-12-01'), kind: 'ingreso' as const }]
    const all = spendingBreakdown(txs, p, prev, 'todo')
    expect(all.map(r => r.category_id)).toEqual(['arr', 'mer', 'gym'])
    expect(all[1].total).toBe(500000); expect(all[1].prev).toBe(400000)
    expect(all[0].share).toBeCloseTo(1500000 / 2100000)
    expect(spendingBreakdown(txs, p, prev, 'hogar').map(r => r.category_id)).toEqual(['arr', 'mer'])
    expect(spendingBreakdown(txs, p, prev, { user: 'b' }).map(r => r.category_id)).toEqual(['gym'])
  })
})
