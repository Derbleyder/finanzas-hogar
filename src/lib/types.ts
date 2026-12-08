export type Kind = 'gasto' | 'ingreso'
export type Scope = 'hogar' | 'personal'
export type InvType = 'vehiculo' | 'ganado' | 'cdt' | 'acciones' | 'inmueble' | 'otro'

export interface Household { id: string; name: string; join_code: string; cycle_start_day: number }
export interface Member {
  household_id: string; user_id: string; display_name: string
  pay_frequency: 'mensual' | 'quincenal'; pay_days: number[]
}
export interface IncomeBase { id: string; user_id: string; amount: number; effective_from: string }
export interface Category { id: string; name: string; kind: Kind; default_scope: Scope; icon: string }
export interface Transaction {
  id: string; kind: Kind; scope: Scope; category_id: string | null; amount: number; date: string
  user_id: string; description: string | null; is_basic_income: boolean
}
export interface Investment {
  id: string; owner_id: string; type: InvType; name: string; details: Record<string, string>
  purchase_cost: number; purchase_date: string; status: 'activa' | 'vendida'
  sale_price: number | null; sale_costs: number; sale_date: string | null; notes: string | null
}
export interface InvestmentExpense { id: string; investment_id: string; date: string; concept: string; amount: number }

export interface Snapshot {
  household: Household
  members: Member[]
  incomeBases: IncomeBase[]
  categories: Category[]
  transactions: Transaction[]
  investments: Investment[]
  investmentExpenses: InvestmentExpense[]
}
