import type { Transaction, TransactionType, UserProfile, WorkspaceMode } from '../types'
import {
  expenseCategories,
  incomeCategories,
  personalExpenseCategories,
  personalIncomeCategories,
  schoolExpenseCategories,
  schoolIncomeCategories,
} from './finance'
import { supabase } from './supabase'

export const defaultIncomeCategories = incomeCategories
export const defaultExpenseCategories = expenseCategories

const normalizeWorkspace = (value?: string | null, category?: string, type?: TransactionType): WorkspaceMode => {
  if (value === 'sekolah' || value === 'pribadi') return value
  if (category) {
    if (type === 'income' && schoolIncomeCategories.includes(category) && !personalIncomeCategories.includes(category)) {
      return 'sekolah'
    }
    if (type === 'expense' && schoolExpenseCategories.includes(category) && !personalExpenseCategories.includes(category)) {
      return 'sekolah'
    }
  }
  return 'pribadi'
}

export const normalizeProfile = (user: { id: string; email?: string | null; user_metadata?: { full_name?: string } | null }): UserProfile => ({
  id: user.id,
  full_name: user.user_metadata?.full_name ?? user.email?.split('@')[0] ?? 'Pengguna',
  email: user.email ?? '',
})

export const ensureProfileExists = async (userId: string, fullName: string, email: string) => {
  if (!supabase) return null

  const { data, error } = await supabase
    .from('profiles')
    .upsert({ id: userId, full_name: fullName, email }, { onConflict: 'id' })
    .select()
    .single()

  if (error) throw error
  return data as UserProfile
}

export const syncDefaultCategories = async (userId: string) => {
  if (!supabase) return

  const workspaceRows = [
    ...personalIncomeCategories.map((name) => ({ user_id: userId, workspace: 'pribadi' as const, name, type: 'income' as const })),
    ...personalExpenseCategories.map((name) => ({ user_id: userId, workspace: 'pribadi' as const, name, type: 'expense' as const })),
    ...schoolIncomeCategories.map((name) => ({ user_id: userId, workspace: 'sekolah' as const, name, type: 'income' as const })),
    ...schoolExpenseCategories.map((name) => ({ user_id: userId, workspace: 'sekolah' as const, name, type: 'expense' as const })),
  ]

  const { error } = await supabase
    .from('categories')
    .upsert(workspaceRows, { onConflict: 'user_id,workspace,type,name' })

  if (error) {
    const legacyRows = [
      ...defaultIncomeCategories.map((name) => ({ user_id: userId, name, type: 'income' as const })),
      ...defaultExpenseCategories.map((name) => ({ user_id: userId, name, type: 'expense' as const })),
    ]
    const { error: legacyError } = await supabase
      .from('categories')
      .upsert(legacyRows, { onConflict: 'user_id,name,type' })
    if (legacyError) throw legacyError
  }
}

export const fetchProfileByUser = async (userId: string): Promise<UserProfile | null> => {
  if (!supabase) return null

  const { data, error } = await supabase.from('profiles').select('*').eq('id', userId).maybeSingle()

  if (error && error.code !== 'PGRST116') throw error
  if (!data) return null

  return {
    id: data.id,
    full_name: data.full_name,
    email: data.email,
  }
}

export const mapTransactionRow = (row: any): Transaction => {
  const categoryName = row.categories?.name ?? row.category ?? 'Lain-lain'
  const txType: TransactionType = row.type === 'expense' ? 'expense' : 'income'
  return {
    id: row.id,
    user_id: row.user_id,
    workspace: normalizeWorkspace(row.workspace ?? row.categories?.workspace, categoryName, txType),
    type: txType,
    category: categoryName,
    description: row.description,
    amount: Number(row.amount),
    transaction_date: row.transaction_date,
    payment_method: row.payment_method ?? undefined,
    notes: row.notes ?? '',
  }
}

export const fetchTransactionsByUser = async (userId: string, workspace?: WorkspaceMode): Promise<Transaction[]> => {
  if (!supabase) return []

  let query = supabase
    .from('transactions')
    .select('*, categories(name, workspace)')
    .eq('user_id', userId)

  if (workspace) {
    query = query.eq('workspace', workspace)
  }

  const { data, error } = await query
    .order('transaction_date', { ascending: false })
    .order('created_at', { ascending: false })

  if (error) {
    const { data: fallbackData, error: fallbackError } = await supabase
      .from('transactions')
      .select('*, categories(name)')
      .eq('user_id', userId)
      .order('transaction_date', { ascending: false })
      .order('created_at', { ascending: false })

    if (fallbackError) throw fallbackError
    const mapped = (fallbackData ?? []).map(mapTransactionRow)
    return workspace ? mapped.filter((item) => (item.workspace ?? 'pribadi') === workspace) : mapped
  }

  return (data ?? []).map(mapTransactionRow)
}

const resolveOrCreateCategoryId = async (userId: string, workspace: WorkspaceMode, type: TransactionType, categoryName: string): Promise<string> => {
  if (!supabase) throw new Error('Supabase belum dikonfigurasi.')

  const { data: categoryData, error: categoryError } = await supabase
    .from('categories')
    .select('id')
    .eq('user_id', userId)
    .eq('workspace', workspace)
    .eq('name', categoryName)
    .eq('type', type)
    .maybeSingle()

  if (!categoryError && categoryData?.id) {
    return categoryData.id
  }

  if (!categoryError) {
    const { data: newCategory, error: insertError } = await supabase
      .from('categories')
      .upsert(
        { user_id: userId, workspace, name: categoryName, type },
        { onConflict: 'user_id,workspace,type,name' },
      )
      .select('id')
      .single()

    if (!insertError && newCategory?.id) {
      return newCategory.id
    }
  }

  // Fallback if workspace column / constraint is not yet migrated on remote DB
  const { data: legacyCategory, error: legacyError } = await supabase
    .from('categories')
    .select('id')
    .eq('user_id', userId)
    .eq('name', categoryName)
    .eq('type', type)
    .maybeSingle()

  if (legacyError) throw legacyError
  if (legacyCategory?.id) return legacyCategory.id

  const { data: createdLegacy, error: insertLegacyError } = await supabase
    .from('categories')
    .upsert(
      { user_id: userId, name: categoryName, type },
      { onConflict: 'user_id,name,type' },
    )
    .select('id')
    .single()

  if (insertLegacyError) throw insertLegacyError
  return createdLegacy.id
}

export const createTransaction = async (transaction: Transaction): Promise<Transaction> => {
  if (!supabase) throw new Error('Supabase belum dikonfigurasi.')

  const workspace: WorkspaceMode = transaction.workspace ?? 'pribadi'
  const categoryId = await resolveOrCreateCategoryId(transaction.user_id, workspace, transaction.type, transaction.category)

  const { data, error } = await supabase
    .from('transactions')
    .insert({
      id: transaction.id,
      user_id: transaction.user_id,
      workspace,
      category_id: categoryId,
      type: transaction.type,
      description: transaction.description,
      amount: Number(transaction.amount),
      transaction_date: transaction.transaction_date,
      payment_method: transaction.payment_method ?? null,
      notes: transaction.notes ?? '',
    })
    .select('*, categories(name, workspace)')
    .single()

  if (error) {
    const { data: fallbackData, error: fallbackError } = await supabase
      .from('transactions')
      .insert({
        id: transaction.id,
        user_id: transaction.user_id,
        category_id: categoryId,
        type: transaction.type,
        description: transaction.description,
        amount: Number(transaction.amount),
        transaction_date: transaction.transaction_date,
        payment_method: transaction.payment_method ?? null,
        notes: transaction.notes ?? '',
      })
      .select('*, categories(name)')
      .single()

    if (fallbackError) throw fallbackError
    return { ...mapTransactionRow(fallbackData), workspace }
  }

  return mapTransactionRow(data)
}

export const updateTransactionById = async (transaction: Transaction): Promise<Transaction> => {
  if (!supabase) throw new Error('Supabase belum dikonfigurasi.')

  const workspace: WorkspaceMode = transaction.workspace ?? 'pribadi'
  const categoryId = await resolveOrCreateCategoryId(transaction.user_id, workspace, transaction.type, transaction.category)

  const { data, error } = await supabase
    .from('transactions')
    .update({
      workspace,
      category_id: categoryId,
      type: transaction.type,
      description: transaction.description,
      amount: Number(transaction.amount),
      transaction_date: transaction.transaction_date,
      payment_method: transaction.payment_method ?? null,
      notes: transaction.notes ?? '',
      updated_at: new Date().toISOString(),
    })
    .eq('id', transaction.id)
    .eq('user_id', transaction.user_id)
    .select('*, categories(name, workspace)')
    .single()

  if (error) {
    const { data: fallbackData, error: fallbackError } = await supabase
      .from('transactions')
      .update({
        category_id: categoryId,
        type: transaction.type,
        description: transaction.description,
        amount: Number(transaction.amount),
        transaction_date: transaction.transaction_date,
        payment_method: transaction.payment_method ?? null,
        notes: transaction.notes ?? '',
        updated_at: new Date().toISOString(),
      })
      .eq('id', transaction.id)
      .eq('user_id', transaction.user_id)
      .select('*, categories(name)')
      .single()

    if (fallbackError) throw fallbackError
    return { ...mapTransactionRow(fallbackData), workspace }
  }

  return mapTransactionRow(data)
}

export const deleteTransactionById = async (transactionId: string, userId: string) => {
  if (!supabase) throw new Error('Supabase belum dikonfigurasi.')

  const { error } = await supabase.from('transactions').delete().eq('id', transactionId).eq('user_id', userId)
  if (error) throw error
}
