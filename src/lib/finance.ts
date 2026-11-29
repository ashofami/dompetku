import type { Transaction, TransactionType, WorkspaceMode } from '../types'

export const workspaceLabels: Record<WorkspaceMode, string> = {
  pribadi: 'Keuangan Pribadi',
  sekolah: 'Bendahara Sekolah',
}

export const personalIncomeCategories = [
  'Gaji',
  'Freelance',
  'Bonus',
  'Investasi',
  'Bisnis',
  'Hadiah',
  'Lain-lain',
]

export const personalExpenseCategories = [
  'Makan',
  'Jajan',
  'Hiburan',
  'Transportasi',
  'Belanja',
  'Tagihan',
  'Kesehatan',
  'Pendidikan',
  'Lain-lain',
]

export const schoolIncomeCategories = [
  'Tabungan',
  'BOS',
  'KJP',
  'SPP',
  'Pendapatan Akhir Tahun',
]

export const schoolExpenseCategories = [
  'ATK & Administrasi',
  'Kegiatan Pembelajaran',
  'Kegiatan Siswa',
  'Ujian & Evaluasi',
  'Sarana & Prasarana',
  'Kebersihan & Sanitasi',
  'Listrik, Air & Internet',
  'Pemeliharaan Gedung',
  'Honorarium & Jasa',
  'Konsumsi',
  'Transportasi & Perjalanan Dinas',
  'Kesehatan & Keamanan',
  'Seragam & Perlengkapan',
  'Pajak & Administrasi Bank',
]

export const categoriesByWorkspace: Record<WorkspaceMode, { income: string[]; expense: string[] }> = {
  pribadi: {
    income: personalIncomeCategories,
    expense: personalExpenseCategories,
  },
  sekolah: {
    income: schoolIncomeCategories,
    expense: schoolExpenseCategories,
  },
}

export const getCategoriesByWorkspace = (workspace: WorkspaceMode, type: TransactionType): string[] =>
  categoriesByWorkspace[workspace]?.[type] ?? categoriesByWorkspace.pribadi[type]

export const incomeCategories = [...personalIncomeCategories, ...schoolIncomeCategories]
export const expenseCategories = [...personalExpenseCategories, ...schoolExpenseCategories]

export const categoryColors: Record<string, string> = {
  // Pribadi - Pendapatan
  Gaji: '#16a34a',
  Freelance: '#0d9488',
  Bonus: '#10b981',
  Investasi: '#2563eb',
  Bisnis: '#4f46e5',
  Hadiah: '#8b5cf6',
  // Pribadi - Pengeluaran
  Makan: '#ef4444',
  Jajan: '#f97316',
  Hiburan: '#8b5cf6',
  Transportasi: '#3b82f6',
  Belanja: '#ec4899',
  Tagihan: '#f59e0b',
  Kesehatan: '#10b981',
  Pendidikan: '#06b6d4',
  // Sekolah - Pendapatan
  Tabungan: '#0ea5e9',
  BOS: '#16a34a',
  KJP: '#0d9488',
  SPP: '#2563eb',
  'Pendapatan Akhir Tahun': '#7c3aed',
  // Sekolah - Pengeluaran
  'ATK & Administrasi': '#0f172a',
  'Kegiatan Pembelajaran': '#2563eb',
  'Kegiatan Siswa': '#8b5cf6',
  'Ujian & Evaluasi': '#6366f1',
  'Sarana & Prasarana': '#f59e0b',
  'Kebersihan & Sanitasi': '#14b8a6',
  'Listrik, Air & Internet': '#06b6d4',
  'Pemeliharaan Gedung': '#ea580c',
  'Honorarium & Jasa': '#10b981',
  Konsumsi: '#ef4444',
  'Transportasi & Perjalanan Dinas': '#3b82f6',
  'Kesehatan & Keamanan': '#22c55e',
  'Seragam & Perlengkapan': '#ec4899',
  'Pajak & Administrasi Bank': '#64748b',
  // Umum
  'Lain-lain': '#64748b',
}

const FALLBACK_COLORS = [
  '#0f172a',
  '#14b8a6',
  '#f59e0b',
  '#8b5cf6',
  '#ef4444',
  '#10b981',
  '#f97316',
  '#3b82f6',
  '#ec4899',
  '#06b6d4',
  '#84cc16',
  '#6366f1',
]

export const getCategoryColor = (category: string, index = 0): string =>
  categoryColors[category] ?? FALLBACK_COLORS[index % FALLBACK_COLORS.length]

export const paymentMethods = ['Cash', 'Transfer Bank', 'E-Wallet', 'Kartu Debit', 'Kartu Kredit', 'Lainnya']

export const monthNames = [
  'Januari',
  'Februari',
  'Maret',
  'April',
  'Mei',
  'Juni',
  'Juli',
  'Agustus',
  'September',
  'Oktober',
  'November',
  'Desember',
]

export const formatRupiah = (value: number) =>
  new Intl.NumberFormat('id-ID', {
    style: 'currency',
    currency: 'IDR',
    maximumFractionDigits: 0,
  }).format(value)

export const getMonthLabel = (monthIndex: number) => monthNames[monthIndex] ?? 'Bulan'

export const getDaysInMonth = (year: number, month: number) => new Date(year, month + 1, 0).getDate()

export const generateId = () =>
  typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `dompetku-${Date.now()}-${Math.random()}`

export const getTodayISO = () => new Date().toISOString().split('T')[0]

export const sumTransactions = (items: Transaction[], type: TransactionType) =>
  items
    .filter((item) => item.type === type)
    .reduce((total, item) => total + Number(item.amount || 0), 0)

export const getInitialTransactions = (userId: string): Transaction[] => {
  const baseDate = new Date()
  const year = baseDate.getFullYear()
  const month = baseDate.getMonth()

  return [
    {
      id: generateId(),
      user_id: userId,
      type: 'income',
      category: 'Gaji',
      description: 'Gaji bulanan',
      amount: 5600000,
      transaction_date: new Date(year, month, 1).toISOString().split('T')[0],
    },
    {
      id: generateId(),
      user_id: userId,
      type: 'income',
      category: 'Freelance',
      description: 'Freelance desain',
      amount: 850000,
      transaction_date: new Date(year, month, 8).toISOString().split('T')[0],
    },
    {
      id: generateId(),
      user_id: userId,
      type: 'expense',
      category: 'Makan',
      description: 'Makan siang',
      amount: 45000,
      transaction_date: new Date(year, month, 2).toISOString().split('T')[0],
      payment_method: 'Cash',
    },
    {
      id: generateId(),
      user_id: userId,
      type: 'expense',
      category: 'Transportasi',
      description: 'Bensin',
      amount: 120000,
      transaction_date: new Date(year, month, 5).toISOString().split('T')[0],
      payment_method: 'Transfer Bank',
    },
    {
      id: generateId(),
      user_id: userId,
      type: 'expense',
      category: 'Tagihan',
      description: 'Internet',
      amount: 190000,
      transaction_date: new Date(year, month, 10).toISOString().split('T')[0],
      payment_method: 'E-Wallet',
    },
    {
      id: generateId(),
      user_id: userId,
      type: 'expense',
      category: 'Belanja',
      description: 'Belanja kebutuhan',
      amount: 260000,
      transaction_date: new Date(year, month, 15).toISOString().split('T')[0],
      payment_method: 'Kartu Debit',
    },
  ]
}

