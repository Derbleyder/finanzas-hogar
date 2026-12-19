// Interpreta el texto leído (OCR) de un desprendible de nómina o una factura.
import type { Category, Kind, Scope } from './types'

export interface OcrSuggestion {
  kind: Kind
  scope: Scope
  amount: number | null
  basicSalary: number | null
  net?: number | null
  /** Otros devengados del desprendible (primas, comisiones, extras, bonos, auxilios): ingreso personal */
  extras?: number | null
  /** Descuentos del desprendible (salud, pensión, préstamos…): gastos personales de quien recibe la nómina */
  deductions?: { label: string; amount: number; categoryName: string; fromIncome: boolean }[]
  date: string | null
  categoryName: string | null
  description: string
}

/** Convierte "$ 1.234.567,89", "1,234,567.89" o "1234567" a número. */
export function parseMoney(raw: string): number | null {
  if (/^\s*-/.test(raw)) return null // negativos no válidos
  const s = raw.replace(/[^\d.,]/g, '')
  if (!s || !/\d/.test(s)) return null
  const lastDot = s.lastIndexOf('.'), lastComma = s.lastIndexOf(',')
  const decIdx = Math.max(lastDot, lastComma)
  // Es decimal solo si hay 1-2 dígitos al final
  if (decIdx >= 0 && s.length - decIdx - 1 <= 2 && s.length - decIdx - 1 > 0) {
    const int = s.slice(0, decIdx).replace(/[.,]/g, '')
    const n = Number(int + '.' + s.slice(decIdx + 1))
    return Number.isFinite(n) ? n : null
  }
  const n = Number(s.replace(/[.,]/g, ''))
  return Number.isFinite(n) && n > 0 ? n : null
}

// El separador de miles debe ser el mismo en todo el número: así \"10.50 680,487.00\" (cantidad + valor) no se une en 50.680.487
const MONEY = /\$?\s*\d{1,3}([., ])\d{3}(?:\1\d{3})*(?:[.,]\d{1,2})?(?![\d.,]?\d)|\$?\s*\d{4,}(?:[.,]\d{1,2})?(?![\d.,]?\d)/g

function moneyInLine(line: string): number | null {
  const all = line.match(MONEY)
  if (!all) return null
  const vals = all.map(v => parseMoney(v.replace(/\s/g, ''))).filter((v): v is number => v != null && v >= 1000)
  return vals.length ? vals[vals.length - 1] : null
}

export function norm(s: string) { return s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase() }

function findAmount(lines: string[], keys: RegExp[]): number | null {
  for (const k of keys) {
    for (let i = 0; i < lines.length; i++) {
      if (k.test(norm(lines[i]))) {
        const v = moneyInLine(lines[i]) ?? (lines[i + 1] ? moneyInLine(lines[i + 1]) : null)
        if (v != null) return v
      }
    }
  }
  return null
}

const MESES: Record<string, number> = { ene: 1, feb: 2, mar: 3, abr: 4, may: 5, jun: 6, jul: 7, ago: 8, sep: 9, set: 9, oct: 10, nov: 11, dic: 12 }
export function findDate(text: string): string | null {
  const t = norm(text)
  let m = t.match(/\b(20\d{2})[-/.](\d{1,2})[-/.](\d{1,2})\b/)
  if (m) return iso(+m[1], +m[2], +m[3])
  m = t.match(/\b(\d{1,2})[-/.](\d{1,2})[-/.](20\d{2})\b/)
  if (m) return iso(+m[3], +m[2], +m[1])
  m = t.match(/\b(\d{1,2})\s*(?:de\s+)?(ene|feb|mar|abr|may|jun|jul|ago|sep|set|oct|nov|dic)[a-z]*\.?\s*(?:de\s+|del\s+)?(20\d{2})\b/)
  if (m) return iso(+m[3], MESES[m[2]], +m[1])
  return null
}
function iso(y: number, mo: number, d: number) {
  if (mo < 1 || mo > 12 || d < 1) return null
  if (d > new Date(Date.UTC(y, mo, 0)).getUTCDate()) return null // ej. 31 de febrero
  return `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`
}

const BILL_HINTS: [RegExp, string][] = [
  [/energia|electric|kwh|enel|codensa|epm energia|celsia|air-e|afinia|essa/, 'Luz'],
  [/acueducto|alcantarillado|agua|m3/, 'Agua'],
  [/gas natural|vanti|gases|gas /, 'Gas'],
  [/internet|fibra|claro|movistar|tigo|etb|wom/, 'Internet'],
  [/arriendo|canon de arrendamiento/, 'Arriendo'],
  [/administracion|propiedad horizontal|conjunto/, 'Administración'],
  [/supermercado|exito|d1|ara|jumbo|olimpica|carulla|makro/, 'Mercado'],
]

const DEDUCCIONES: [RegExp, string, string][] = [
  [/\b(salud|eps)\b/, 'Salud (EPS)', 'Seguridad social'],
  [/solidaridad/, 'Fondo de solidaridad', 'Pensión'],
  [/\b(pension|afp)\b/, 'Pensión', 'Pensión'],
  [/retencion|rete\s*fuente|retefuente/, 'Retención en la fuente', 'Otros'],
  [/prestamo|libranza|credito/, 'Préstamo / libranza', 'Otros'],
  [/cooperativa|fondo\s*de\s*empleados/, 'Fondo de empleados', 'Ahorro'],
  [/aporte\s*voluntario|ahorro|afc/, 'Ahorro voluntario', 'Ahorro'],
  [/embargo/, 'Embargo', 'Otros'],
  [/medicina\s*prepagada|prepag|medisanit|colsanitas|sura\s*prepag/, 'Medicina prepagada', 'Seguridad social'],
  [/poliza|seguro/, 'Seguro', 'Seguros'],
  [/educacion|universidad|colegio|matricula|auxilio\s*educativo/, 'Educación', 'Educación'],
]
/** Descuentos de ley que salen del sueldo: se restan del ingreso del hogar */
const LEGALES = ['Salud (EPS)', 'Fondo de solidaridad', 'Pensión', 'Retención en la fuente']
/** Descuentos del desprendible: renglones bajo "Deducciones" o con nombres típicos (salud, pensión…). */
function findDeductions(lines: string[]) {
  const n = lines.map(norm)
  const start = n.findIndex(l => /deduccion|descuento/.test(l) && !/total/.test(l))
  const end = n.findIndex((l, i) => i > start && /neto|total\s*deduc|total\s*descuento|total\s*a\s*pagar/.test(l))
  const out: { label: string; amount: number; categoryName: string; fromIncome: boolean }[] = []
  n.forEach((l, i) => {
    if (/total|neto|devengad|basico|sueldo|salario/.test(l)) return
    const inBlock = start >= 0 && i > start && (end < 0 || i < end)
    const m = DEDUCCIONES.find(([re]) => re.test(l))
    // Si el desprendible tiene sección de deducciones, solo se toma lo de esa sección (un "auxilio educativo" devengado no es descuento)
    if (start >= 0 ? !inBlock : !m) return
    const amount = moneyInLine(lines[i]); if (amount == null) return
    out.push({ label: m ? m[1] : lines[i].replace(/[$\d.,%\s]+$/, '').replace(/^(?=\S*\d)[A-Z0-9]{3,6}\s+/, '').trim().slice(0, 60) || 'Descuento', amount, categoryName: m ? m[2] : 'Otros', fromIncome: !!m && LEGALES.includes(m[1]) })
  })
  return out
}

/** Fin del periodo de liquidación (segunda fecha del renglón de periodo, o del siguiente), o null. */
function periodEnd(lines: string[]): string | null {
  for (let i = 0; i < lines.length; i++) {
    if (!/periodo/.test(norm(lines[i]))) continue
    for (const l of [lines[i], lines[i + 1] ?? '']) {
      const ds = [...l.matchAll(/\d{1,2}[-/.]\d{1,2}[-/.]20\d{2}|20\d{2}[-/.]\d{1,2}[-/.]\d{1,2}/g)].map(m => findDate(m[0])).filter(Boolean) as string[]
      if (ds.length >= 2) return ds[1]
    }
  }
  return null
}

/** Días del periodo de pago ("Periodo: 16/11/2026 al 30/11/2026"), o null. */
function periodDays(lines: string[]): number | null {
  for (let i = 0; i < lines.length; i++) {
    if (!/periodo|del\s.+\sal\s/.test(norm(lines[i]))) continue
    for (const l of [lines[i], lines[i + 1] ?? '']) {
      const ds = [...l.matchAll(/\d{1,2}[-/.]\d{1,2}[-/.]20\d{2}|20\d{2}[-/.]\d{1,2}[-/.]\d{1,2}/g)].map(m => findDate(m[0])).filter(Boolean) as string[]
      if (ds.length >= 2) return Math.round((Date.parse(ds[1]) - Date.parse(ds[0])) / 864e5) + 1
    }
  }
  return null
}

export function parseDocument(text: string): OcrSuggestion {
  const lines = text.split(/\r?\n/).map(l => l.trim()).filter(Boolean)
  const n = norm(text)
  const isPayslip = /(nomina|desprendible|comprobante de pago|devengado|deducciones|salario|sueldo|neto a pagar|colilla)/.test(n)
  let date = findDate(text)
  if (isPayslip) {
    // Preferir la fecha de pago o el final del periodo ("del 16/11 al 30/11")
    const payLine = lines.find(l => /fecha\s*de\s*pago/.test(norm(l)))
    const alMatch = norm(text).match(/\bal\s+(\d{1,2}[-/.]\d{1,2}[-/.]20\d{2}|20\d{2}[-/.]\d{1,2}[-/.]\d{1,2})/)
    date = (payLine && findDate(payLine)) || (alMatch && findDate(alMatch[1])) || periodEnd(lines) || date
    const net = findAmount(lines, [/neto\s*a\s*pagar/, /total\s*a\s*pagar/, /neto\s*pagado/, /valor\s*neto/, /\bneto\b/, /total\s*devengado/])
    const basic = findAmount(lines, [/(salario|sueldo)\s*basico/, /basico/, /(salario|sueldo)\b/])
    // Lo devengado como sueldo en ESTE pago (ej. "Sueldo quincena 3.500.000"), sin extras, bonos, recargos ni auxilios
    const earned = findAmount(lines, [/(sueldo|salario)\s*(basico\s*)?(de\s*la\s*)?quincena/, /(sueldo|salario)\s*(basico\s*)?quincenal/, /basico\s*(quincenal|devengado|del\s*periodo)/,
      /(sueldo|salario)\s*(basico\s*)?(devengado|del\s*periodo|ordinario|del\s*mes|mensual)/])
    const days = periodDays(lines)
    const base = earned ?? (basic != null && days != null && days <= 16 ? Math.round(basic / 2) : basic)
    // Lo demás devengado (primas, comisiones, horas extra, bonos…) va aparte como ingreso personal
    const totalDev = findAmount(lines, [/total\s*deveng/, /total\s*ingresos/])
    let extras: number | null = null
    if (base != null && totalDev != null && totalDev > base) extras = Math.round(totalDev - base)
    else if (base != null) {
      const kw = /(prima|comision|hora[s]?\s*extra|extra[s]?\b|recargo|bonificacion|bono|incentivo|auxilio|vacaciones)/
      const sum = lines.filter(l => kw.test(norm(l)) && !/total|deduc|descuento/.test(norm(l))).map(moneyInLine).filter((v): v is number => v != null).reduce((a, v) => a + v, 0)
      extras = sum > 0 ? Math.round(sum) : null
    }
    const deductions = findDeductions(lines)
    // Ingreso del hogar = solo el salario básico del periodo; si no aparece, el neto
    return { kind: 'ingreso', scope: base ? 'hogar' : 'personal', amount: base ?? net, basicSalary: basic, net, extras, deductions, date, categoryName: 'Salario', description: base ? 'Nómina: salario básico' : 'Nómina (desprendible)' }
  }
  let categoryName: string | null = null
  for (const [re, name] of BILL_HINTS) if (re.test(n)) { categoryName = name; break }
  const total = findAmount(lines, [/total\s*a\s*pagar/, /valor\s*a\s*pagar/, /total\s*factura/, /\btotal\b/, /valor/])
  const scope: Scope = categoryName ? 'hogar' : 'personal'
  return { kind: 'gasto', scope, amount: total, basicSalary: null, date, categoryName, description: categoryName ? `Factura ${categoryName}` : 'Recibo' }
}

export function matchCategory(cats: Category[], name: string | null, kind: Kind): Category | undefined {
  if (!name) return undefined
  return cats.find(c => c.kind === kind && norm(c.name) === norm(name))
}
