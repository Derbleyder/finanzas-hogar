import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import type { NewCria, NewTx, RecurringItem, Snapshot } from './types'
import { recurringDateIn } from './finance'

export type Table = 'settlements' | 'unit_weights' | 'investment_units' | 'recurring_items' | 'transactions' | 'income_bases' | 'investments' | 'investment_expenses' | 'categories' | 'members' | 'households'
export interface User { id: string; email: string }

export interface Repo {
  mode: 'supabase' | 'demo'
  currentUser(): Promise<User | null>
  signIn(email: string, password: string): Promise<void>
  signUp(email: string, password: string): Promise<{ needsConfirm: boolean }>
  signOut(): Promise<void>
  /** true si se abrió la app desde el enlace de "olvidé mi contraseña" */
  recovery: boolean
  resetPassword(email: string): Promise<void>
  updatePassword(password: string): Promise<void>
  /** Revisa contra la base real que estén todas las tablas y columnas que usa la app */
  checkSetup(): Promise<{ item: string; script: string; ok: boolean; detail?: string }[]>
  load(): Promise<Snapshot | null>
  createHousehold(name: string, displayName: string): Promise<void>
  joinHousehold(code: string, displayName: string): Promise<void>
  addTransaction(tx: NewTx, basic: number | null): Promise<void>
  setCycleStart(day: number): Promise<void>
  rotateJoinCode(): Promise<void>
  applyRecurring(start: string, end: string): Promise<number>
  addInvestmentExpense(investmentId: string, date: string, concept: string, amount: number, unitIds: string[], next?: string | null): Promise<void>
  markNextDone(expenseId: string, done: boolean): Promise<void>
  addCria(c: NewCria): Promise<string>
  insert(table: Table, row: Record<string, unknown>): Promise<string>
  update(table: Table, id: Record<string, unknown>, patch: Record<string, unknown>): Promise<void>
  remove(table: Table, id: string): Promise<void>
  subscribe(onChange: () => void): () => void
}

// ---------------- Supabase ----------------
export class SupabaseRepo implements Repo {
  mode = 'supabase' as const
  sb: SupabaseClient
  recovery = typeof location !== 'undefined' && /type=recovery/.test(location.hash + location.search)
  constructor(url: string, key: string) {
    this.sb = createClient(url, key, { auth: { persistSession: true, autoRefreshToken: true } })
    this.sb.auth.onAuthStateChange(ev => { if (ev === 'PASSWORD_RECOVERY') this.recovery = true })
  }
  async checkSetup() {
    const checks: [string, string, string, string][] = [
      ['Movimientos', '001', 'transactions', 'id'], ['Categorías', '001', 'categories', 'id'], ['Inversiones', '001', 'investments', 'id'],
      ['Gastos fijos', '002', 'recurring_items', 'id'], ['Animales', '003', 'investment_units', 'mother_id'], ['Tratamientos por animal', '003', 'investment_expense_units', 'unit_id'],
      ['Presupuestos', '004', 'categories', 'monthly_budget'], ['Pesajes', '004', 'unit_weights', 'id'], ['Próximas aplicaciones', '004', 'investment_expenses', 'next_due'], ['Pagos entre ustedes', '005', 'settlements', 'id'], 
    ]
    const base = await Promise.all(checks.map(async ([item, script, table, col]) => {
      const { error } = await this.sb.from(table).select(col).limit(1)
      return { item, script, ok: !error, detail: error?.message }
    }))
    // Scripts que solo agregan categorías: se reconocen por una categoría que crean
    const cat = async (item: string, script: string, name: string) => {
      const { data, error } = await this.sb.from('categories').select('id').eq('name', name).limit(1)
      return { item, script, ok: !error && !!data?.length, detail: error?.message }
    }
    return [...base, await cat('Categorías Pensión, Parafiscales, Gym, Seguros y Educación', '006', 'Educación'), await cat('Ingresos del hogar (nómina) y extras', '007', 'Comisiones')]
  }
  async resetPassword(email: string) {
    const { error } = await this.sb.auth.resetPasswordForEmail(email, { redirectTo: location.origin + location.pathname })
    if (error) throw new Error(traducir(error.message))
  }
  async updatePassword(password: string) {
    const { error } = await this.sb.auth.updateUser({ password })
    if (error) throw new Error(traducir(error.message))
    this.recovery = false
  }
  async currentUser() {
    const { data } = await this.sb.auth.getUser()
    return data.user ? { id: data.user.id, email: data.user.email ?? '' } : null
  }
  async signIn(email: string, password: string) {
    const { error } = await this.sb.auth.signInWithPassword({ email, password })
    if (error) throw new Error(traducir(error.message))
  }
  async signUp(email: string, password: string) {
    const { data, error } = await this.sb.auth.signUp({ email, password, options: { emailRedirectTo: location.origin + location.pathname } })
    if (error) throw new Error(traducir(error.message))
    return { needsConfirm: !data.session }
  }
  async signOut() { await this.sb.auth.signOut() }
  async load(): Promise<Snapshot | null> {
    const u = await this.currentUser(); if (!u) return null
    const { data: me, error: meErr } = await this.sb.from('members').select('household_id').eq('user_id', u.id).maybeSingle()
    if (meErr) throw new Error(traducir(meErr.message))
    if (!me) return null
    const h = me.household_id
    const q = (t: string, order?: string) => { const r = this.sb.from(t).select('*').eq('household_id', h); return order ? r.order(order, { ascending: false }) : r }
    // Tablas de mejoras: si aún no se corrió su script en Supabase, la app sigue funcionando sin ellas
    const optional = async (t: string) => { const r = await q(t); return r.error ? [] : r.data! }
    const [hh, members, ib, cats, txs, invs, ie, rec, units, eu, uw, st] = await Promise.all([
      this.sb.from('households').select('*').eq('id', h).single(),
      q('members'), q('income_bases'), q('categories'), q('transactions', 'date'), q('investments', 'purchase_date'), q('investment_expenses', 'date'), optional('recurring_items'),
      optional('investment_units'), optional('investment_expense_units'), optional('unit_weights'), optional('settlements'),
    ])
    for (const r of [hh, members, ib, cats, txs, invs, ie]) if (r.error) throw new Error(traducir(r.error.message))
    return {
      household: hh.data, members: members.data!, incomeBases: ib.data!, categories: cats.data!,
      transactions: txs.data!, investments: invs.data!, investmentExpenses: ie.data!, recurringItems: rec, investmentUnits: units, expenseUnits: eu, unitWeights: uw, settlements: st,
    }
  }
  async createHousehold(name: string, displayName: string) {
    const { error } = await this.sb.rpc('create_household', { p_name: name, p_display_name: displayName })
    if (error) throw new Error(traducir(error.message))
  }
  async joinHousehold(code: string, displayName: string) {
    const { data, error } = await this.sb.rpc('join_household', { p_code: code, p_display_name: displayName })
    if (error) throw new Error(traducir(error.message))
    if (!data) throw new Error('Código inválido o vencido. Pide uno nuevo a tu pareja.')
  }
  async addTransaction(tx: NewTx, basic: number | null) {
    const { error } = await this.sb.rpc('add_transaction', {
      p_kind: tx.kind, p_scope: tx.scope, p_category: tx.category_id, p_amount: tx.amount, p_date: tx.date,
      p_user: tx.user_id, p_description: tx.description, p_basic: basic,
    })
    if (error) throw new Error(traducir(error.message))
  }
  async setCycleStart(day: number) {
    const { error } = await this.sb.rpc('set_cycle_start', { p_day: day })
    if (error) throw new Error(traducir(error.message))
  }
  async applyRecurring(start: string, end: string) {
    const { data, error } = await this.sb.rpc('apply_recurring', { p_start: start, p_end: end })
    if (error) throw new Error(traducir(error.message))
    return Number(data ?? 0)
  }
  async addInvestmentExpense(investmentId: string, date: string, concept: string, amount: number, unitIds: string[], next: string | null = null) {
    const { error } = await this.sb.rpc('add_investment_expense', { p_investment: investmentId, p_date: date, p_concept: concept, p_amount: amount, p_units: unitIds, ...(next ? { p_next: next } : {}) })
    if (error) throw new Error(traducir(error.message))
  }
  async markNextDone(expenseId: string, done: boolean) {
    const { error } = await this.sb.rpc('mark_next_done', { p_expense: expenseId, p_done: done })
    if (error) throw new Error(traducir(error.message))
  }
  async addCria(c: NewCria) {
    const { data, error } = await this.sb.rpc('add_cria', { p_name: c.name, p_born: c.born, p_cost: c.cost, p_owner: c.owner, p_notes: c.notes, p_mother: c.motherUnit, p_mother_inv: c.motherInv })
    if (error) throw new Error(traducir(error.message))
    return data as string
  }
  async rotateJoinCode() {
    const { error } = await this.sb.rpc('rotate_join_code')
    if (error) throw new Error(traducir(error.message))
  }
  async insert(table: Table, row: Record<string, unknown>) {
    const { data, error } = await this.sb.from(table).insert(row).select().single()
    if (error) throw new Error(traducir(error.message))
    return (data as { id?: string }).id ?? ''
  }
  async update(table: Table, id: Record<string, unknown>, patch: Record<string, unknown>) {
    let q = this.sb.from(table).update(patch)
    for (const [k, v] of Object.entries(id)) q = q.eq(k, v as string)
    const { data, error } = await q.select()
    if (error) throw new Error(traducir(error.message))
    if (!data?.length) throw new Error('No tienes permiso para cambiar este registro')
  }
  async remove(table: Table, id: string) {
    const { data, error } = await this.sb.from(table).delete().eq('id', id).select()
    if (error) throw new Error(traducir(error.message))
    if (!data?.length) throw new Error('Solo quien lo registró puede eliminarlo')
  }
  subscribe(onChange: () => void) {
    const ch = this.sb.channel('cambios')
    for (const t of ['transactions', 'investments', 'investment_expenses', 'income_bases', 'households', 'members', 'recurring_items', 'investment_units', 'investment_expense_units', 'unit_weights', 'categories', 'settlements']) {
      ch.on('postgres_changes', { event: '*', schema: 'public', table: t }, () => onChange())
    }
    ch.subscribe()
    return () => { void this.sb.removeChannel(ch) }
  }
}

function traducir(msg: string) {
  if (/Invalid login/i.test(msg)) return 'Correo o contraseña incorrectos'
  if (/Email not confirmed/i.test(msg)) return 'Confirma tu correo antes de entrar'
  if (/already registered/i.test(msg)) return 'Ese correo ya está registrado'
  if (/Password should be/i.test(msg)) return 'La contraseña debe tener al menos 8 caracteres'
  if (/rate limit|only request this after|security purposes/i.test(msg)) return 'Espera un minuto antes de pedir otro correo'
  if (/should be different/i.test(msg)) return 'La contraseña nueva debe ser distinta a la anterior'
  if (/Failed to fetch|NetworkError/i.test(msg)) return 'Sin conexión con el servidor. Revisa tu internet e intenta de nuevo.'
  return msg
}

// ---------------- Modo demo (solo en este celular) ----------------
type DB = Record<string, Record<string, unknown>[]>
const KEY = 'finanzas-demo-v1'
const uid = () => (crypto.randomUUID ? crypto.randomUUID() : Math.random().toString(36).slice(2) + Date.now().toString(36))

export class DemoRepo implements Repo {
  mode = 'demo' as const
  private listeners = new Set<() => void>()
  private storage: Storage
  constructor(storage: Storage = localStorage) { this.storage = storage }
  private db(): DB { return JSON.parse(this.storage.getItem(KEY) ?? '{}') }
  private save(db: DB) { this.storage.setItem(KEY, JSON.stringify(db)); this.listeners.forEach(l => l()) }
  async currentUser() { const db = this.db(); return (db.session?.[0] as unknown as User) ?? null }
  async signIn(email: string) { const db = this.db(); db.session = [{ id: 'demo-user', email }]; this.save(db) }
  async signUp(email: string) { await this.signIn(email); return { needsConfirm: false } }
  async signOut() { const db = this.db(); delete db.session; this.save(db) }
  recovery = false
  async checkSetup() { return [] }
  async resetPassword() { /* demo: nada que enviar */ }
  async updatePassword() { this.recovery = false }
  async load(): Promise<Snapshot | null> {
    const db = this.db(); const h = db.households?.[0]
    if (!h) return null
    const all = (t: string) => (db[t] ?? []) as never[]
    const byDate = (t: string, f: string) => [...all(t)].sort((a, b) => String(b[f]).localeCompare(String(a[f])))
    return {
      household: h as never, members: all('members'), incomeBases: all('income_bases'), categories: all('categories'),
      transactions: byDate('transactions', 'date'), investments: byDate('investments', 'purchase_date'), investmentExpenses: byDate('investment_expenses', 'date'),
      recurringItems: all('recurring_items'), investmentUnits: all('investment_units'), expenseUnits: all('investment_expense_units'), unitWeights: all('unit_weights'), settlements: byDate('settlements', 'date'),
    }
  }
  async createHousehold(name: string, displayName: string) {
    const db = this.db(); const id = uid()
    db.households = [{ id, name, join_code: 'DEMO', cycle_start_day: 1, cycle_history: [{ day: 1, from: '2000-01-01' }] }]
    db.members = [
      { household_id: id, user_id: 'demo-user', display_name: displayName, pay_frequency: 'mensual', pay_days: [30] },
      { household_id: id, user_id: 'demo-pareja', display_name: 'Pareja', pay_frequency: 'quincenal', pay_days: [15, 30] },
    ]
    const c = (name: string, kind: string, default_scope: string, icon: string) => ({ id: uid(), household_id: id, name, kind, default_scope, icon })
    db.categories = [
      c('Luz', 'gasto', 'hogar', '💡'), c('Agua', 'gasto', 'hogar', '🚰'), c('Gas', 'gasto', 'hogar', '🔥'), c('Internet', 'gasto', 'hogar', '📶'),
      c('Arriendo', 'gasto', 'hogar', '🏠'), c('Administración', 'gasto', 'hogar', '🏢'), c('Mercado', 'gasto', 'hogar', '🛒'), c('Mascotas', 'gasto', 'hogar', '🐾'),
      c('Transporte', 'gasto', 'personal', '🚌'), c('Salud', 'gasto', 'personal', '🩺'), c('Ropa', 'gasto', 'personal', '👕'), c('Celular', 'gasto', 'personal', '📱'),
      c('Ocio', 'gasto', 'personal', '🎉'), c('Pensión', 'gasto', 'personal', '👴'), c('Parafiscales', 'gasto', 'personal', '🧾'), c('Gym', 'gasto', 'personal', '🏋️'), c('Seguridad social', 'gasto', 'personal', '🏥'), c('Ahorro', 'gasto', 'personal', '🐷'), c('Seguros', 'gasto', 'personal', '🛡️'), c('Educación', 'gasto', 'personal', '🎓'), c('Otros', 'gasto', 'personal', '•'),
      c('Salario', 'ingreso', 'hogar', '💼'), c('Comisiones', 'ingreso', 'personal', '💰'), c('Horas extra', 'ingreso', 'personal', '⏱️'), c('Primas', 'ingreso', 'personal', '🎁'), c('Prima / bono', 'ingreso', 'personal', '🎁'), c('Venta inversión', 'ingreso', 'personal', '📈'), c('Otros ingresos', 'ingreso', 'personal', '➕'),
    ]
    this.save(db)
  }
  async joinHousehold() { throw new Error('En modo demo no se puede unir a otro hogar') }
  async addTransaction(tx: NewTx, basic: number | null) {
    if (basic != null && (basic <= 0 || tx.kind !== 'ingreso')) throw new Error('Ingreso básico inválido')
    await this.insert('transactions', { ...tx, is_basic_income: basic != null, created_by: 'demo-user' })
    if (basic != null) {
      const db = this.db(); const ex = (db.income_bases ?? []).find(b => b.user_id === tx.user_id && b.effective_from === tx.date)
      if (ex) await this.update('income_bases', { id: ex.id }, { amount: basic })
      else await this.insert('income_bases', { user_id: tx.user_id, amount: basic, effective_from: tx.date })
    }
  }
  async setCycleStart(day: number) {
    const db = this.db(); const h = db.households[0] as { cycle_history: { day: number; from: string }[] }
    const t = new Date(); const pad = (n: number) => String(n).padStart(2, '0')
    let y = t.getFullYear(), m = t.getMonth() + 1
    if (t.getDate() > day) { m++; if (m > 12) { m = 1; y++ } }
    const from = `${y}-${pad(m)}-${pad(day)}`
    await this.update('households', { id: (h as unknown as { id: string }).id }, { cycle_start_day: day, cycle_history: [...h.cycle_history.filter(c => c.from < from), { day, from }] })
  }
  async rotateJoinCode() {}
  async addInvestmentExpense(investmentId: string, date: string, concept: string, amount: number, unitIds: string[], next: string | null = null) {
    if (amount < 0) throw new Error('Valor inválido')
    if (next && next <= date) throw new Error('La próxima fecha debe ser posterior')
    const id = await this.insert('investment_expenses', { investment_id: investmentId, date, concept, amount, created_by: 'demo-user', next_due: next, next_done: false })
    const db = this.db(); db.investment_expense_units = [...(db.investment_expense_units ?? []), ...unitIds.map(u => ({ expense_id: id, unit_id: u }))]; this.save(db)
  }
  async markNextDone(expenseId: string, done: boolean) { await this.update('investment_expenses', { id: expenseId }, { next_done: done }) }
  async addCria(c: NewCria) {
    let m = c.motherUnit
    if (!m) {
      const mi = (this.db().investments ?? []).find(i => i.id === c.motherInv && i.type === 'ganado') as { name: string } | undefined
      if (!mi) throw new Error('Madre inválida')
      m = ((this.db().investment_units ?? []).find(u => u.investment_id === c.motherInv) as { id: string } | undefined)?.id
        ?? await this.insert('investment_units', { investment_id: c.motherInv, label: mi.name.slice(0, 60), status: 'activa', created_by: 'demo-user' })
    }
    const inv = await this.insert('investments', { type: 'ganado', name: c.name, purchase_cost: c.cost, purchase_date: c.born, owner_id: c.owner, details: { origen: 'cría' }, notes: c.notes, status: 'activa', sale_costs: 0, created_by: 'demo-user' })
    await this.insert('investment_units', { investment_id: inv, label: c.name.slice(0, 60), status: 'activa', mother_id: m, born_date: c.born, created_by: 'demo-user' })
    return inv
  }
  async applyRecurring(start: string, end: string) {
    const db = this.db(); let n = 0
    for (const r of (db.recurring_items ?? []) as unknown as RecurringItem[]) {
      if (!r.active) continue
      const date = recurringDateIn(r.day_of_month, start, end); if (!date) continue
      if ((db.transactions ?? []).some(t => t.recurring_id === r.id && t.recurring_period === start)) continue
      db.transactions = [...(db.transactions ?? []), { id: uid(), household_id: (db.households[0] as { id: string }).id, kind: r.kind, scope: r.scope, category_id: r.category_id,
        amount: r.amount, date, user_id: r.user_id, description: r.description, is_basic_income: false, created_by: 'demo-user', recurring_id: r.id, recurring_period: start }]
      n++
    }
    if (n) this.save(db)
    return n
  }
  async insert(table: Table, row: Record<string, unknown>) {
    const db = this.db(); const id = uid()
    const hid = (db.households?.[0] as { id: string } | undefined)?.id
    db[table] = [...(db[table] ?? []), { id, household_id: hid, created_by: 'demo-user', ...row }]
    this.save(db); return id
  }
  async update(table: Table, id: Record<string, unknown>, patch: Record<string, unknown>) {
    const db = this.db()
    db[table] = (db[table] ?? []).map(r => Object.entries(id).every(([k, v]) => r[k] === v) ? { ...r, ...patch } : r)
    this.save(db)
  }
  async remove(table: Table, id: string) {
    const db = this.db()
    db[table] = (db[table] ?? []).filter(r => r.id !== id)
    if (table === 'investments') {
      const units = new Set((db.investment_units ?? []).filter(r => r.investment_id === id).map(r => r.id))
      db.investment_expenses = (db.investment_expenses ?? []).filter(r => r.investment_id !== id)
      db.investment_units = (db.investment_units ?? []).filter(r => r.investment_id !== id)
      db.investment_expense_units = (db.investment_expense_units ?? []).filter(r => !units.has(r.unit_id))
    }
    if (table === 'investment_expenses') db.investment_expense_units = (db.investment_expense_units ?? []).filter(r => r.expense_id !== id)
    if (table === 'investment_units') { db.investment_expense_units = (db.investment_expense_units ?? []).filter(r => r.unit_id !== id); db.unit_weights = (db.unit_weights ?? []).filter(r => r.unit_id !== id) }
    this.save(db)
  }
  subscribe(onChange: () => void) { this.listeners.add(onChange); return () => { this.listeners.delete(onChange) } }
}

export function makeRepo(): Repo {
  const url = import.meta.env.VITE_SUPABASE_URL as string | undefined
  const key = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined
  if (url && key && localStorage.getItem('forzar-demo') !== '1') return new SupabaseRepo(url, key)
  return new DemoRepo()
}
