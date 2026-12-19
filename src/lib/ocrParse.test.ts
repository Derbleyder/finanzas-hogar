import { describe, expect, it } from 'vitest'
import { findDate, parseDocument, parseMoney } from './ocrParse'
import { cell } from './csv'

describe('parseMoney', () => {
  it.each([['$ 1.234.567', 1234567], ['1,234,567.50', 1234567.5], ['2.500.000,00', 2500000], ['850000', 850000], ['$185.430', 185430]])('%s', (s, v) => expect(parseMoney(s)).toBe(v))
  it('vacío', () => expect(parseMoney('abc')).toBeNull())
})
describe('fechas', () => {
  it.each([['Fecha: 30/11/2026', '2026-11-30'], ['2026-12-05', '2026-12-05'], ['Pagado el 15 de noviembre de 2026', '2026-11-15'], ['Fecha límite 5 DIC 2026', '2026-12-05']])('%s', (s, v) => expect(findDate(s)).toBe(v))
})
describe('desprendible de nómina', () => {
  const t = `EMPRESA SAS  NIT 900.123.456-7
COMPROBANTE DE PAGO DE NOMINA
Periodo: 16/11/2026 al 30/11/2026
Empleado: ANDRES
SALARIO BASICO   $ 7.000.000
DEVENGADOS
Sueldo quincena  3.500.000
Aux. conectividad  100.000
DEDUCCIONES
Salud 4%  140.000
Pension 4%  140.000
TOTAL DEVENGADO 3.600.000
NETO A PAGAR $ 3.320.000`
  it('lee neto, básico y fecha', () => {
    const s = parseDocument(t)
    expect(s).toMatchObject({ kind: 'ingreso', scope: 'hogar', amount: 3500000, extras: 100000, net: 3320000, basicSalary: 7000000, categoryName: 'Salario', date: '2026-11-30' })
  })
})
describe('factura de servicio', () => {
  it('luz va al hogar', () => {
    const s = parseDocument(`ENEL Colombia\nEnergía eléctrica\nConsumo 145 kWh\nFecha de pago oportuno 12/12/2026\nTOTAL A PAGAR $ 186.450`)
    expect(s).toMatchObject({ kind: 'gasto', scope: 'hogar', categoryName: 'Luz', amount: 186450, date: '2026-12-12' })
  })
  it('recibo desconocido queda personal', () => {
    expect(parseDocument('Tienda X\nTotal 45.000')).toMatchObject({ scope: 'personal', amount: 45000, categoryName: null })
  })
})
describe('csv', () => {
  it('neutraliza fórmulas', () => { expect(cell('=HYPERLINK("x")')).toBe(`"'=HYPERLINK(""x"")"`); expect(cell(-5)).toBe('-5') })
})
describe('revisión Codex', () => {
  it('quita tildes', async () => { const { norm } = await import('./ocrParse'); expect(norm('Energía Eléctrica Básico')).toBe('energia electrica basico') })
  it('rechaza fechas imposibles', () => { expect(findDate('31/02/2026')).toBeNull(); expect(findDate('2026-12-08')).toBe('2026-12-08') })
  it('rechaza negativos', () => { expect(parseMoney('-100000')).toBeNull() })
  it('nómina con tildes', () => { expect(parseDocument('Nómina\nSalario básico 2.000.000\nNeto a pagar 1.800.000').basicSalary).toBe(2000000) })
})

describe('nómina: solo el básico del periodo, sin extras', () => {
  it('mensual sin línea de quincena: toma el básico, no horas extra', () => {
    const s = parseDocument('Desprendible de nómina\nPeriodo: 01/11/2026 al 30/11/2026\nSalario básico 2.500.000\nHoras extra 300.000\nBonificación 200.000\nNeto a pagar 2.800.000')
    expect(s).toMatchObject({ amount: 2500000, basicSalary: 2500000, net: 2800000, extras: 500000 })
  })
  it('quincena con solo el básico mensual: toma la mitad', () => {
    const s = parseDocument('Nómina\nPeriodo del 01/12/2026 al 15/12/2026\nSalario básico 4.000.000\nRecargo nocturno 150.000\nNeto a pagar 2.050.000')
    expect(s.amount).toBe(2000000)
  })
  it('sin básico: usa el neto', () => { expect(parseDocument('Nómina\nNeto a pagar 1.800.000').amount).toBe(1800000) })
})

describe('descuentos del desprendible', () => {
  it('salud y pensión salen del sueldo, el resto es personal; no confunde devengados', () => {
    const s = parseDocument('Nómina\nPeriodo: 16/11/2026 al 30/11/2026\nSALARIO BASICO 7.000.000\nDEVENGADOS\nSueldo quincena 3.500.000\nComisiones 400.000\nAuxilio educativo 200.000\nDEDUCCIONES\nSalud 4% 156.000\nPension 4% 156.000\nFondo de solidaridad 1% 39.000\nLibranza Banco 250.000\nPóliza de vida 45.000\nTOTAL DEDUCCIONES 646.000\nNETO A PAGAR 3.299.000')
    expect(s.deductions).toEqual([
      { label: 'Salud (EPS)', amount: 156000, categoryName: 'Seguridad social', fromIncome: true },
      { label: 'Pensión', amount: 156000, categoryName: 'Pensión', fromIncome: true },
      { label: 'Fondo de solidaridad', amount: 39000, categoryName: 'Pensión', fromIncome: true },
      { label: 'Préstamo / libranza', amount: 250000, categoryName: 'Otros', fromIncome: false },
      { label: 'Seguro', amount: 45000, categoryName: 'Seguros', fromIncome: false },
    ])
    expect(s.extras).toBe(600000)
  })
})


describe('desprendible real con columna de cantidad (PDF)', () => {
  const txt = `COMPROBANTE DE NÓMINA
COMPAÑÍA EMPRESA SAS PERIODO DE LIQUIDACIÓN
NIT 900000000-1 01/12/2026 31/12/2026
SALARIO BÁSICO: DIVISIÓN DE PERSONAL: MÉTODO RETEFUENTE: %
7,777,000.00 BOGOTÁ - Cundinamarca 2 1.92
DEVENGOS
CÓDIGO DETALLE CONCEPTO CANTIDAD VALOR
1M45 Bono no salarial únicaVez 0.00 1,296,167.00
1M79 Hora Extra Diurna. MesA. 21.00 972,125.00
1M80 Hora Extra Nocturna MesA 10.50 680,487.00
1M81 Hora Extra Diur Fes.MesA 3.00 238,865.00
1M82 Hora Extra Noct.Fest.MesA 9.50 932,314.00
M010 Sueldo Básico 24.00 6,221,600.00
M400 Vacaciones Disfrutadas 6.00 1,555,400.00
M460 Prima Legal de Servicio 15.00 4,653,547.00
TOTAL DEVENGOS 16,550,505.00
DEDUCCIONES
CÓDIGO DETALLE CONCEPTO CANTIDAD VALOR
2T09 Serv. Claro fijo 0.00 8,400.00
2T21 Ahorro perman-Apor.Foncel 0.00 2,288,205.00
2T49 Desc.Med.Prepag.Medisánit 0.00 179,486.00
T000 Descuento Salud 30.00 434,427.00
T010 Descuento Pensión 30.00 434,427.00
T020 Descuento Solidaridad 30.00 108,607.00
T050 Retención en la Fuente 1.92 224,000.00
TOTAL DEDUCCIONES 3,677,552.00
NETO A PAGAR 12,872,953.00`
  const r = parseDocument(txt)
  it('básico al hogar, extras aparte y fecha fin de periodo', () => {
    expect(r.amount).toBe(7777000); expect(r.scope).toBe('hogar'); expect(r.extras).toBe(8773505)
    expect(r.net).toBe(12872953); expect(r.date).toBe('2026-12-31')
  })
  it('descuentos sin mezclar la columna de cantidad', () => {
    const d = r.deductions!
    expect(d.reduce((a, x) => a + x.amount, 0)).toBe(3677552)
    expect(d.find(x => x.label === 'Retención en la fuente')!.amount).toBe(224000)
    expect(d.find(x => x.label === 'Fondo de solidaridad')!.categoryName).toBe('Pensión')
    expect(d.find(x => x.label === 'Medicina prepagada')!.categoryName).toBe('Seguridad social')
    expect(d.find(x => x.label === 'Serv. Claro fijo')!.fromIncome).toBe(false)
    expect(d.filter(x => x.fromIncome).reduce((a, x) => a + x.amount, 0)).toBe(1201461)
  })
  it('separador de miles con espacio sigue funcionando', () => {
    expect(parseDocument('Desprendible\nSalario básico 2 000 000\nNeto a pagar 1 840 000').amount).toBe(2000000)
  })
})
