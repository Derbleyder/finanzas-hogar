export type Kind = 'gasto' | 'ingreso'
export type Scope = 'hogar' | 'personal'
export type InvType = 'vehiculo' | 'ganado' | 'cdt' | 'acciones' | 'inmueble' | 'otro'

export interface Household { id: string; name: string; join_code: string; join_code_expires_at?: string; cycle_start_day: number; cycle_history: { day: number; from: string }[] }
export interface Member {
  household_id: string; user_id: string; display_name: string
  pay_frequency: 'mensual' | 'quincenal'; pay_days: number[]
}
export interface IncomeBase { id: string; user_id: string; amount: number; effective_from: string }
export interface Category { id: string; name: string; kind: Kind; default_scope: Scope; icon: string; monthly_budget?: number | null }
export interface Transaction {
  id: string; kind: Kind; scope: Scope; category_id: string | null; amount: number; date: string
  user_id: string; description: string | null; is_basic_income: boolean; created_by?: string; recurring_id?: string | null; created_at?: string
}
export interface Investment {
  id: string; owner_id: string; type: InvType; name: string; details: Record<string, string>
  purchase_cost: number; purchase_date: string; status: 'activa' | 'vendida'
  sale_price: number | null; sale_costs: number; sale_date: string | null; notes: string | null; created_by?: string
}
export interface InvestmentExpense { id: string; investment_id: string; date: string; concept: string; amount: number; created_by?: string; next_due?: string | null; next_done?: boolean }
export interface Settlement { id: string; from_user: string; to_user: string; amount: number; date: string; note: string | null; created_by?: string }
export interface UnitWeight { id: string; unit_id: string; date: string; kg: number; created_by?: string }
export interface NewTx { kind: Kind; scope: Scope; category_id: string | null; amount: number; date: string; user_id: string; description: string | null }

export interface RecurringItem {
  id: string; kind: Kind; scope: Scope; category_id: string | null; amount: number; day_of_month: number
  user_id: string; description: string; active: boolean; created_by?: string
}

export interface InvestmentUnit {
  id: string; investment_id: string; label: string; notes: string | null; status: 'activa' | 'vendida' | 'baja'
  sale_price: number | null; sale_date: string | null; created_by?: string
  mother_id?: string | null; born_date?: string | null
}
export interface ExpenseUnit { expense_id: string; unit_id: string }

export interface Snapshot {
  household: Household
  members: Member[]
  incomeBases: IncomeBase[]
  categories: Category[]
  transactions: Transaction[]
  investments: Investment[]
  investmentExpenses: InvestmentExpense[]
  recurringItems: RecurringItem[]
  investmentUnits: InvestmentUnit[]
  expenseUnits: ExpenseUnit[]
  unitWeights: UnitWeight[]
  settlements: Settlement[]
}

export interface NewCria { name: string; born: string; cost: number; owner: string; notes: string | null; motherUnit: string | null; motherInv: string | null }
