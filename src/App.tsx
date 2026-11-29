import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useState,
  type FormEvent,
  type ReactNode,
} from 'react'
import {
  ArrowDownCircle,
  ArrowUpCircle,
  Download,
  Eye,
  EyeOff,
  FileSpreadsheet,
  FileText,
  LayoutDashboard,
  LogOut,
  Menu,
  Pencil,
  Search,
  Settings,
  Trash2,
  Wallet,
  X,
  type LucideIcon,
} from 'lucide-react'
import {
  BrowserRouter,
  Link,
  Navigate,
  NavLink,
  Outlet,
  Route,
  Routes,
  useNavigate,
} from 'react-router-dom'
import {
  CartesianGrid,
  Cell,
  Line,
  LineChart,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import {
  formatRupiah,
  generateId,
  getCategoriesByWorkspace,
  getCategoryColor,
  getDaysInMonth,
  getMonthLabel,
  getTodayISO,
  monthNames,
  paymentMethods,
  sumTransactions,
  workspaceLabels,
} from './lib/finance'
import { createTransaction, deleteTransactionById, ensureProfileExists, fetchProfileByUser, fetchTransactionsByUser, normalizeProfile, syncDefaultCategories, updateTransactionById } from './lib/dompetku'
import { isSupabaseConfigured, supabase } from './lib/supabase'
import type { DraftTransaction, Transaction, TransactionType, UserProfile, WorkspaceMode } from './types'

const WORKSPACE_STORAGE_KEY = 'dompetku-workspace'

const getStoredWorkspace = (): WorkspaceMode => {
  if (typeof window === 'undefined') return 'pribadi'
  const saved = window.localStorage.getItem(WORKSPACE_STORAGE_KEY)
  return saved === 'sekolah' ? 'sekolah' : 'pribadi'
}

const emptyDraft: DraftTransaction = {
  description: '',
  category: '',
  amount: '',
  transaction_date: getTodayISO(),
  payment_method: 'Cash',
  notes: '',
}

type AuthContextType = {
  user: UserProfile | null
  loading: boolean
  login: (email: string, password: string) => Promise<void>
  register: (fullName: string, email: string, password: string) => Promise<void>
  resetPassword: (email: string) => Promise<void>
  logout: () => Promise<void>
  updateProfile: (fullName: string) => Promise<void>
  updatePassword: (newPassword: string) => Promise<void>
}

type FinanceContextType = {
  workspace: WorkspaceMode
  setWorkspace: (mode: WorkspaceMode) => void
  transactions: Transaction[]
  allTransactions: Transaction[]
  addTransaction: (transaction: Transaction) => Promise<void>
  updateTransaction: (id: string, transaction: Transaction) => Promise<void>
  deleteTransaction: (id: string) => Promise<void>
}

const AuthContext = createContext<AuthContextType | null>(null)
const FinanceContext = createContext<FinanceContextType | null>(null)

function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<UserProfile | null>(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    const client = supabase
    if (!client) {
      setLoading(false)
      return
    }

    let isMounted = true

    const hydrate = async () => {
      const { data: { session } } = await client.auth.getSession()
      if (!isMounted) return

      if (session?.user) {
        const profile = await fetchProfileByUser(session.user.id)
        setUser(profile ?? normalizeProfile(session.user))
      } else {
        setUser(null)
      }

      setLoading(false)
    }

    hydrate()

    const { data: { subscription } } = client.auth.onAuthStateChange(async (_event, session) => {
      if (!isMounted) return

      if (session?.user) {
        const profile = await fetchProfileByUser(session.user.id)
        setUser(profile ?? normalizeProfile(session.user))
      } else {
        setUser(null)
      }

      setLoading(false)
    })

    return () => {
      isMounted = false
      subscription.unsubscribe()
    }
  }, [])

  const login = async (email: string, password: string) => {
    if (!supabase) {
      throw new Error('Supabase belum dikonfigurasi. Silakan isi VITE_SUPABASE_URL dan VITE_SUPABASE_ANON_KEY.')
    }

    const { data, error } = await supabase.auth.signInWithPassword({ email, password })
    if (error) {
      const message = error.message.toLowerCase()
      if (message.includes('not confirmed') || message.includes('email') && message.includes('confirm')) {
        throw new Error('Email belum dikonfirmasi. Silakan cek inbox email Anda lalu login kembali.')
      }
      if (message.includes('invalid login credentials')) {
        throw new Error('Email atau password salah, atau email Anda belum dikonfirmasi.')
      }
      if (message.includes('rate limit')) {
        throw new Error('Terlalu banyak percobaan login. Tunggu beberapa menit lalu coba lagi.')
      }
      throw new Error(error.message)
    }

    const profile = await fetchProfileByUser(data.user.id)
    setUser(profile ?? normalizeProfile(data.user))
  }

  const register = async (fullName: string, email: string, password: string) => {
    const trimmedName = fullName.trim()
    const normalizedEmail = email.trim().toLowerCase()

    if (!trimmedName || !normalizedEmail || password.length < 6) {
      throw new Error('Nama, email, dan password wajib diisi dengan benar.')
    }

    if (!supabase) {
      throw new Error('Supabase belum dikonfigurasi. Silakan isi VITE_SUPABASE_URL dan VITE_SUPABASE_ANON_KEY.')
    }

    const { data, error } = await supabase.auth.signUp({
      email: normalizedEmail,
      password,
      options: {
        data: {
          full_name: trimmedName,
        },
      },
    })

    if (error) {
      const message = error.message.toLowerCase()
      if (message.includes('rate limit')) {
        throw new Error('Terlalu banyak permintaan pendaftaran. Tunggu beberapa menit lalu coba lagi.')
      }
      if (message.includes('already')) {
        throw new Error('Email ini sudah terdaftar. Silakan login atau gunakan email lain.')
      }
      throw new Error(error.message)
    }

    if (data.user) {
      await ensureProfileExists(data.user.id, trimmedName, normalizedEmail)
      await syncDefaultCategories(data.user.id)

      if (!data.session) {
        return
      }

      const profile = await fetchProfileByUser(data.user.id)
      setUser(profile ?? { id: data.user.id, full_name: trimmedName, email: normalizedEmail })
    }
  }

  const resetPassword = async (email: string) => {
    const normalizedEmail = email.trim().toLowerCase()
    if (!normalizedEmail) {
      throw new Error('Silakan masukkan alamat email Anda.')
    }

    if (!supabase) {
      throw new Error('Supabase belum dikonfigurasi. Silakan isi VITE_SUPABASE_URL dan VITE_SUPABASE_ANON_KEY.')
    }

    const redirectTo = typeof window !== 'undefined' ? `${window.location.origin}/login` : undefined
    const { error } = await supabase.auth.resetPasswordForEmail(normalizedEmail, redirectTo ? { redirectTo } : undefined)

    if (error) {
      const message = error.message.toLowerCase()
      if (message.includes('rate limit')) {
        throw new Error('Terlalu banyak permintaan reset password. Tunggu beberapa menit lalu coba lagi.')
      }
      throw new Error(error.message)
    }
  }

  const logout = async () => {
    if (!supabase) return
    const { error } = await supabase.auth.signOut()
    if (error) throw error
    setUser(null)
  }

  const updateProfile = async (fullName: string) => {
    if (!user || !supabase) return

    const nextName = fullName.trim()
    if (!nextName) return

    const { error } = await supabase
      .from('profiles')
      .update({ full_name: nextName, updated_at: new Date().toISOString() })
      .eq('id', user.id)

    if (error) throw error

    setUser({ ...user, full_name: nextName })
  }

  const updatePassword = async (newPassword: string) => {
    if (!supabase || !user || newPassword.length < 6) return

    const { error } = await supabase.auth.updateUser({ password: newPassword })
    if (error) throw error
  }

  return (
    <AuthContext.Provider value={{ user, loading, login, register, resetPassword, logout, updateProfile, updatePassword }}>
      {children}
    </AuthContext.Provider>
  )
}

function FinanceProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth()
  const [workspace, setWorkspaceState] = useState<WorkspaceMode>(() => getStoredWorkspace())
  const [allTransactions, setAllTransactions] = useState<Transaction[]>([])

  const setWorkspace = (mode: WorkspaceMode) => {
    setWorkspaceState(mode)
    if (typeof window !== 'undefined') {
      window.localStorage.setItem(WORKSPACE_STORAGE_KEY, mode)
    }
  }

  useEffect(() => {
    const load = async () => {
      if (!user?.id || !supabase) {
        setAllTransactions([])
        return
      }

      try {
        await syncDefaultCategories(user.id).catch((err) => console.warn('Failed to sync default categories', err))
        const rows = await fetchTransactionsByUser(user.id)
        setAllTransactions(rows)
      } catch (error) {
        console.error('Failed to load transactions', error)
        setAllTransactions([])
      }
    }

    load()
  }, [user?.id])

  const transactions = useMemo(
    () => allTransactions.filter((item) => (item.workspace ?? 'pribadi') === workspace),
    [allTransactions, workspace],
  )

  const addTransaction = async (transaction: Transaction) => {
    if (!user?.id || !supabase) return

    const created = await createTransaction({
      ...transaction,
      user_id: user.id,
      workspace: transaction.workspace ?? workspace,
    })
    setAllTransactions((current) => [created, ...current])
  }

  const updateTransaction = async (id: string, transaction: Transaction) => {
    if (!user?.id || !supabase) return

    const updated = await updateTransactionById({
      ...transaction,
      id,
      user_id: user.id,
      workspace: transaction.workspace ?? workspace,
    })
    setAllTransactions((current) => current.map((item) => (item.id === id ? updated : item)))
  }

  const deleteTransaction = async (id: string) => {
    if (!user?.id || !supabase) return

    await deleteTransactionById(id, user.id)
    setAllTransactions((current) => current.filter((item) => item.id !== id))
  }

  return (
    <FinanceContext.Provider value={{ workspace, setWorkspace, transactions, allTransactions, addTransaction, updateTransaction, deleteTransaction }}>
      {children}
    </FinanceContext.Provider>
  )
}

function useAuth() {
  const context = useContext(AuthContext)
  if (!context) throw new Error('AuthContext is missing')
  return context
}

function useFinance() {
  const context = useContext(FinanceContext)
  if (!context) throw new Error('FinanceContext is missing')
  return context
}

function ProtectedRoute({ children }: { children: ReactNode }) {
  const { user } = useAuth()
  return user ? <>{children}</> : <Navigate to="/login" replace />
}

function AppLayout() {
  const [mobileOpen, setMobileOpen] = useState(false)
  const { user, logout } = useAuth()
  const { workspace, setWorkspace } = useFinance()

  const navItems: Array<{ label: string; to: string; icon: LucideIcon }> = [
    { label: 'Dashboard', to: '/', icon: LayoutDashboard },
    { label: 'Pendapatan', to: '/income', icon: ArrowUpCircle },
    { label: 'Pengeluaran', to: '/expense', icon: ArrowDownCircle },
    { label: 'Pengaturan', to: '/settings', icon: Settings },
  ]

  const initials = user?.full_name?.split(' ').slice(0, 2).map((part) => part[0]).join('').toUpperCase() || 'DU'

  return (
    <div className={`app-shell workspace-${workspace}`} data-workspace={workspace}>
      <button className="mobile-menu-button" type="button" onClick={() => setMobileOpen((value) => !value)}>
        {mobileOpen ? <X size={18} /> : <Menu size={18} />}
      </button>

      <aside className={`sidebar ${mobileOpen ? 'open' : ''}`}>
        <div className="brand-box">
          <div className="brand-mark">D</div>
          <div>
            <p className="brand-name">DompetKu</p>
            <span>{workspaceLabels[workspace]}</span>
          </div>
        </div>

        <div className="workspace-switcher" role="group" aria-label="Pilih mode buku kas">
          <span className="workspace-switcher-label">Buku Kas</span>
          <div className="workspace-segmented">
            <button
              type="button"
              className={`workspace-option pribadi ${workspace === 'pribadi' ? 'active' : ''}`}
              onClick={() => setWorkspace('pribadi')}
            >
              Keuangan Pribadi
            </button>
            <button
              type="button"
              className={`workspace-option sekolah ${workspace === 'sekolah' ? 'active' : ''}`}
              onClick={() => setWorkspace('sekolah')}
            >
              Bendahara Sekolah
            </button>
          </div>
        </div>

        <nav className="nav-list">
          {navItems.map(({ label, to, icon: Icon }) => (
            <NavLink key={label} to={to} end={to === '/'} className={({ isActive }) => `nav-item ${isActive ? 'active' : ''}`} onClick={() => setMobileOpen(false)}>
              <Icon size={18} />
              <span>{label}</span>
            </NavLink>
          ))}
        </nav>

        <div className="sidebar-footer">
          <div className="user-card">
            <div className="avatar">{initials}</div>
            <div>
              <strong>{user?.full_name || 'Pengguna'}</strong>
              <small>{user?.email || 'email@example.com'}</small>
            </div>
          </div>

          <button type="button" className="logout-button" onClick={logout}>
            <LogOut size={16} />
            Logout
          </button>

          <div className="watermark">Created by @ashofaya</div>
        </div>
      </aside>

      <div className="content-panel">
        <main className="page-content">
          <Outlet />
        </main>
      </div>
    </div>
  )
}

function LoginPage() {
  const navigate = useNavigate()
  const { login, user } = useAuth()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [error, setError] = useState('')
  const [infoMessage, setInfoMessage] = useState('')

  useEffect(() => {
    const message = sessionStorage.getItem('dompetku-register-message')
    if (message) {
      setInfoMessage(message)
      sessionStorage.removeItem('dompetku-register-message')
    }

    if (user) navigate('/')
  }, [user, navigate])

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    if (isSubmitting) return
    setError('')
    setIsSubmitting(true)

    try {
      await login(email.trim(), password)
      navigate('/')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Login gagal.')
    } finally {
      setIsSubmitting(false)
    }
  }

  return (
    <div className="auth-page">
      <div className="auth-card login-card">
        <div className="auth-header">
          <span className="brand-badge">D</span>
          <h2>Masuk ke DompetKu</h2>
        </div>

        <form onSubmit={submit} className="auth-form">
          <label>
            <span>Email</span>
            <input
              type="email"
              autoComplete="email"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              placeholder="email@contoh.com"
              required
            />
          </label>

          <label>
            <span>Password</span>
            <div className="password-input-wrap">
              <input
                type={showPassword ? 'text' : 'password'}
                autoComplete="current-password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                placeholder="••••••••"
                required
              />
              <button
                type="button"
                className="password-toggle-btn"
                onClick={() => setShowPassword((value) => !value)}
                aria-label={showPassword ? 'Sembunyikan password' : 'Tampilkan password'}
              >
                {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
              </button>
            </div>
          </label>

          {error ? <div className="error-box" role="alert">{error}</div> : null}
          {infoMessage ? <div className="success-box">{infoMessage}</div> : null}

          <button type="submit" className="primary-button auth-submit-button" disabled={isSubmitting}>
            {isSubmitting ? 'Memproses...' : 'Login'}
          </button>
        </form>

        <div className="auth-links">
          <Link to="/register">Registrasi</Link>
          <Link to="/forgot-password">Lupa Password</Link>
        </div>

        <div className="watermark auth-watermark">Created by @ashofaya</div>
      </div>
    </div>
  )
}

function RegisterPage() {
  const navigate = useNavigate()
  const { register, user } = useAuth()
  const [fullName, setFullName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [showConfirmPassword, setShowConfirmPassword] = useState(false)
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [error, setError] = useState('')
  const [successMessage, setSuccessMessage] = useState('')

  useEffect(() => {
    if (user) navigate('/')
  }, [user, navigate])

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    if (isSubmitting) return
    setError('')
    setSuccessMessage('')

    if (password !== confirmPassword) {
      setError('Konfirmasi password tidak cocok.')
      return
    }

    setIsSubmitting(true)
    try {
      await register(fullName, email, password)
      const info = 'Registrasi berhasil. Cek email Anda untuk verifikasi sebelum login.'
      setSuccessMessage(info)
      sessionStorage.setItem('dompetku-register-message', info)
      navigate('/login')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Registrasi gagal.')
    } finally {
      setIsSubmitting(false)
    }
  }

  return (
    <div className="auth-page">
      <div className="auth-card">
        <div className="auth-header">
          <span className="brand-badge">D</span>
          <h2>Buat akun DompetKu</h2>
        </div>

        <form onSubmit={submit} className="auth-form">
          <label>
            <span>Nama lengkap</span>
            <input
              type="text"
              autoComplete="name"
              value={fullName}
              onChange={(event) => setFullName(event.target.value)}
              placeholder="Nama lengkap"
              required
            />
          </label>

          <label>
            <span>Email</span>
            <input
              type="email"
              autoComplete="email"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              placeholder="email@contoh.com"
              required
            />
          </label>

          <label>
            <span>Password</span>
            <div className="password-input-wrap">
              <input
                type={showPassword ? 'text' : 'password'}
                autoComplete="new-password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                placeholder="Minimal 6 karakter"
                required
              />
              <button
                type="button"
                className="password-toggle-btn"
                onClick={() => setShowPassword((value) => !value)}
                aria-label={showPassword ? 'Sembunyikan password' : 'Tampilkan password'}
              >
                {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
              </button>
            </div>
          </label>

          <label>
            <span>Konfirmasi password</span>
            <div className="password-input-wrap">
              <input
                type={showConfirmPassword ? 'text' : 'password'}
                autoComplete="new-password"
                value={confirmPassword}
                onChange={(event) => setConfirmPassword(event.target.value)}
                placeholder="Ulangi password"
                required
              />
              <button
                type="button"
                className="password-toggle-btn"
                onClick={() => setShowConfirmPassword((value) => !value)}
                aria-label={showConfirmPassword ? 'Sembunyikan konfirmasi password' : 'Tampilkan konfirmasi password'}
              >
                {showConfirmPassword ? <EyeOff size={18} /> : <Eye size={18} />}
              </button>
            </div>
          </label>

          {error ? <div className="error-box" role="alert">{error}</div> : null}
          {successMessage ? <div className="success-box">{successMessage}</div> : null}

          <button type="submit" className="primary-button auth-submit-button" disabled={isSubmitting}>
            {isSubmitting ? 'Memproses...' : 'Daftar'}
          </button>
        </form>

        <div className="auth-links">
          <Link to="/login">Sudah punya akun?</Link>
        </div>

        <div className="watermark auth-watermark">Created by @ashofaya</div>
      </div>
    </div>
  )
}

function ForgotPasswordPage() {
  const navigate = useNavigate()
  const { resetPassword, user } = useAuth()
  const [email, setEmail] = useState('')
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [error, setError] = useState('')
  const [successMessage, setSuccessMessage] = useState('')

  useEffect(() => {
    if (user) navigate('/')
  }, [user, navigate])

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    if (isSubmitting) return
    setError('')
    setSuccessMessage('')
    setIsSubmitting(true)

    try {
      await resetPassword(email)
      setSuccessMessage('Link reset password telah dikirim ke email Anda. Silakan cek kotak masuk atau folder spam.')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal mengirim link reset password.')
    } finally {
      setIsSubmitting(false)
    }
  }

  return (
    <div className="auth-page">
      <div className="auth-card">
        <div className="auth-header">
          <span className="brand-badge">D</span>
          <h2>Lupa Password</h2>
        </div>

        <form onSubmit={submit} className="auth-form">
          <label>
            <span>Email terdaftar</span>
            <input
              type="email"
              autoComplete="email"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              placeholder="email@contoh.com"
              required
            />
          </label>

          {error ? <div className="error-box" role="alert">{error}</div> : null}
          {successMessage ? <div className="success-box">{successMessage}</div> : null}

          <button type="submit" className="primary-button auth-submit-button" disabled={isSubmitting}>
            {isSubmitting ? 'Memproses...' : 'Kirim Link Reset'}
          </button>
        </form>

        <div className="auth-links">
          <Link to="/login">Kembali ke Login</Link>
          <Link to="/register">Registrasi</Link>
        </div>

        <div className="watermark auth-watermark">Created by @ashofaya</div>
      </div>
    </div>
  )
}

function DashboardPage() {
  const { transactions, workspace } = useFinance()
  const { user } = useAuth()
  const [selectedMonth, setSelectedMonth] = useState(new Date().getMonth())
  const [selectedYear, setSelectedYear] = useState(new Date().getFullYear())
  const [printRequestedAt, setPrintRequestedAt] = useState<Date | null>(null)
  const reportTitle = workspace === 'sekolah' ? 'Laporan Pertanggungjawaban Bendahara Sekolah' : 'Laporan Keuangan Pribadi'

  const totalIncome = useMemo(() => sumTransactions(transactions, 'income'), [transactions])
  const totalExpense = useMemo(() => sumTransactions(transactions, 'expense'), [transactions])
  const totalBalance = totalIncome - totalExpense
  const reportTransactions = useMemo(
    () => [...transactions].sort((a, b) => a.transaction_date.localeCompare(b.transaction_date)),
    [transactions],
  )

  useEffect(() => {
    if (!printRequestedAt) return

    const printTimeout = window.setTimeout(() => window.print(), 0)

    return () => window.clearTimeout(printTimeout)
  }, [printRequestedAt])

  const monthIncome = useMemo(
    () => transactions.filter((item) => item.type === 'income' && matchesMonth(item.transaction_date, selectedMonth, selectedYear)).reduce((total, item) => total + Number(item.amount || 0), 0),
    [transactions, selectedMonth, selectedYear],
  )

  const monthExpense = useMemo(
    () => transactions.filter((item) => item.type === 'expense' && matchesMonth(item.transaction_date, selectedMonth, selectedYear)).reduce((total, item) => total + Number(item.amount || 0), 0),
    [transactions, selectedMonth, selectedYear],
  )

  const incomeSeries = useMemo(
    () => buildDailySeries(transactions.filter((item) => item.type === 'income'), selectedYear, selectedMonth),
    [transactions, selectedMonth, selectedYear],
  )

  const expenseSeries = useMemo(
    () => buildDailySeries(transactions.filter((item) => item.type === 'expense'), selectedYear, selectedMonth),
    [transactions, selectedMonth, selectedYear],
  )

  const xAxisTicks = useMemo(() => {
    const days = getDaysInMonth(selectedYear, selectedMonth)
    return ['1', '5', '10', '15', '20', '25', '30'].filter((day) => Number(day) <= days)
  }, [selectedMonth, selectedYear])

  const hasIncomeData = useMemo(() => incomeSeries.some((point) => point.amount > 0), [incomeSeries])
  const hasExpenseData = useMemo(() => expenseSeries.some((point) => point.amount > 0), [expenseSeries])

  const donutData = useMemo(() => {
    const grouped = new Map<string, number>()
    const monthExpenseItems = transactions.filter((item) => item.type === 'expense' && matchesMonth(item.transaction_date, selectedMonth, selectedYear))

    monthExpenseItems.forEach((item) => {
      grouped.set(item.category, (grouped.get(item.category) ?? 0) + Number(item.amount || 0))
    })

    return Array.from(grouped.entries())
      .map(([name, value]) => ({ name, value, percent: monthExpense > 0 ? (value / monthExpense) * 100 : 0 }))
      .sort((a, b) => b.value - a.value)
  }, [monthExpense, selectedMonth, selectedYear, transactions])

  const recentTransactions = useMemo(
    () => [...transactions].sort((a, b) => new Date(b.transaction_date).getTime() - new Date(a.transaction_date).getTime()).slice(0, 10),
    [transactions],
  )

  const exportCsv = () => {
    const rows: Array<Array<string | number>> = [
      [reportTitle],
      ['Buku Kas', workspaceLabels[workspace]],
      ['Nama', user?.full_name ?? 'Pengguna'],
      ['Tanggal ekspor', formatDate(new Date().toISOString().slice(0, 10))],
      ['Total Saldo', formatRupiah(totalBalance)],
      ['Total Pendapatan', formatRupiah(totalIncome)],
      ['Total Pengeluaran', formatRupiah(totalExpense)],
      [],
      ['Tanggal', 'Jenis', 'Kategori', 'Keterangan', 'Nominal (Rp)', 'Metode Pembayaran', 'Catatan'],
      ...reportTransactions.map((item) => [
        item.transaction_date,
        item.type === 'income' ? 'Pendapatan' : 'Pengeluaran',
        item.category,
        item.description,
        Number(item.amount),
        item.payment_method ?? '',
        item.notes ?? '',
      ]),
    ]
    const csv = `\uFEFF${rows.map((row) => row.map((value) => {
      const text = String(value)
      const safeText = /^[=+\-@\t\r]/.test(text) ? `'${text}` : text
      return `"${safeText.replaceAll('"', '""')}"`
    }).join(',')).join('\r\n')}`
    const downloadUrl = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }))
    const link = document.createElement('a')
    link.href = downloadUrl
    link.download = `laporan-${workspace}-${getTodayISO()}.csv`
    link.click()
    window.setTimeout(() => URL.revokeObjectURL(downloadUrl), 0)
  }

  return (
    <div className="dashboard-page">
      <div className="toolbar-row">
        <div>
          <div className="header-meta-row">
            <p className="section-label">Filter Bulan & Tahun</p>
            <span className={`workspace-badge ${workspace}`}>{workspaceLabels[workspace]}</span>
          </div>
          <h2 className="page-title">Ringkasan {workspaceLabels[workspace]}</h2>
        </div>

        <div className="filters">
          <label>
            <span>Bulan</span>
            <select value={selectedMonth} onChange={(event) => setSelectedMonth(Number(event.target.value))}>
              {monthNames.map((name, index) => (
                <option key={name} value={index}>{name}</option>
              ))}
            </select>
          </label>

          <label>
            <span>Tahun</span>
            <select value={selectedYear} onChange={(event) => setSelectedYear(Number(event.target.value))}>
              {[2024, 2025, 2026, 2027].map((year) => (
                <option key={year} value={year}>{year}</option>
              ))}
            </select>
          </label>
        </div>
      </div>

      <section className="report-export" aria-labelledby="report-export-title">
        <div>
          <h2 id="report-export-title">Export Laporan</h2>
          <p>Unduh ringkasan saldo dan seluruh rincian transaksi. Untuk PDF, pilih “Simpan sebagai PDF” di dialog cetak.</p>
        </div>
        <div className="report-export-actions">
          <button type="button" className="report-button report-button-pdf" onClick={() => setPrintRequestedAt(new Date())}>
            <FileText size={17} />
            Export PDF
          </button>
          <button type="button" className="report-button report-button-csv" onClick={exportCsv}>
            <FileSpreadsheet size={17} />
            <Download size={16} />
            Export Excel / CSV
          </button>
        </div>
      </section>

      <section className="print-report" aria-label={reportTitle}>
        <h1>{reportTitle}</h1>
        <p>Buku Kas: {workspaceLabels[workspace]}</p>
        <p>Nama: {user?.full_name || 'Pengguna'}</p>
        <p>Tanggal ekspor: {printRequestedAt ? formatDate(printRequestedAt.toISOString().slice(0, 10)) : ''}</p>

        <div className="print-report-summary">
          <div><span>Total Saldo</span><strong>{formatRupiah(totalBalance)}</strong></div>
          <div><span>Total Pendapatan</span><strong>{formatRupiah(totalIncome)}</strong></div>
          <div><span>Total Pengeluaran</span><strong>{formatRupiah(totalExpense)}</strong></div>
        </div>

        <h2>Rincian Transaksi</h2>
        <table>
          <thead>
            <tr>
              <th>Tanggal</th>
              <th>Jenis</th>
              <th>Kategori</th>
              <th>Keterangan</th>
              <th>Metode Pembayaran</th>
              <th>Catatan</th>
              <th>Nominal</th>
            </tr>
          </thead>
          <tbody>
            {reportTransactions.length ? reportTransactions.map((item) => (
              <tr key={item.id}>
                <td>{formatDate(item.transaction_date)}</td>
                <td>{item.type === 'income' ? 'Pendapatan' : 'Pengeluaran'}</td>
                <td>{item.category}</td>
                <td>{item.description}</td>
                <td>{item.payment_method || '-'}</td>
                <td>{item.notes || '-'}</td>
                <td>{formatRupiah(Number(item.amount))}</td>
              </tr>
            )) : (
              <tr><td colSpan={7}>Belum ada transaksi.</td></tr>
            )}
          </tbody>
        </table>

        <div className="print-report-signatures">
          <div>
            <p>Mengetahui,<br />Kepala Sekolah</p>
            <span />
            <strong>(........................................)</strong>
          </div>
          <div>
            <p>Bendahara</p>
            <span />
            <strong>({user?.full_name || '........................................'})</strong>
          </div>
        </div>
      </section>

      <div className="summary-grid">
        <StatCard
          title="Total Saldo"
          value={formatRupiah(totalBalance)}
          tone="neutral"
          icon={Wallet}
          isNegative={totalBalance < 0}
        />
        <StatCard
          title="Total Pendapatan"
          value={formatRupiah(monthIncome)}
          tone="income"
          icon={ArrowUpCircle}
        />
        <StatCard
          title="Total Pengeluaran"
          value={formatRupiah(monthExpense)}
          tone="expense"
          icon={ArrowDownCircle}
        />
      </div>

      <div className="chart-grid">
        <ChartCard title="Grafik Pendapatan" subtitle={`${getMonthLabel(selectedMonth)} ${selectedYear}`}>
          <ResponsiveContainer width="100%" height={300}>
            <LineChart data={incomeSeries}>
              <CartesianGrid strokeDasharray="3 3" stroke="#dbe7f0" />
              <XAxis dataKey="label" ticks={xAxisTicks} interval={0} tick={{ fontSize: 12 }} />
              <YAxis
                domain={hasIncomeData ? [0, 'auto'] : [0, 100000]}
                allowDecimals={false}
                tickFormatter={(value) => formatCompact(value)}
                tick={{ fontSize: 12 }}
              />
              <Tooltip formatter={(value) => [formatRupiah(Number(value ?? 0)), 'Pendapatan']} labelFormatter={(label) => `Tanggal: ${label}`} />
              <Line type="linear" dataKey="amount" stroke="#16a34a" strokeWidth={3} dot={{ r: 2 }} activeDot={{ r: 5 }} />
            </LineChart>
          </ResponsiveContainer>
        </ChartCard>

        <ChartCard title="Grafik Pengeluaran" subtitle={`${getMonthLabel(selectedMonth)} ${selectedYear}`}>
          <ResponsiveContainer width="100%" height={300}>
            <LineChart data={expenseSeries}>
              <CartesianGrid strokeDasharray="3 3" stroke="#dbe7f0" />
              <XAxis dataKey="label" ticks={xAxisTicks} interval={0} tick={{ fontSize: 12 }} />
              <YAxis
                domain={hasExpenseData ? [0, 'auto'] : [0, 100000]}
                allowDecimals={false}
                tickFormatter={(value) => formatCompact(value)}
                tick={{ fontSize: 12 }}
              />
              <Tooltip formatter={(value) => [formatRupiah(Number(value ?? 0)), 'Pengeluaran']} labelFormatter={(label) => `Tanggal: ${label}`} />
              <Line type="linear" dataKey="amount" stroke="#ef4444" strokeWidth={3} dot={{ r: 2 }} activeDot={{ r: 5 }} />
            </LineChart>
          </ResponsiveContainer>
        </ChartCard>
      </div>

      <div className="dashboard-lower-grid">
        <ChartCard title="Donut Chart Pengeluaran Berdasarkan Kategori" subtitle={`${getMonthLabel(selectedMonth)} ${selectedYear}`}>
          <div className="donut-wrap">
            <div className="donut-chart-box">
              <ResponsiveContainer width="100%" height={240}>
                <PieChart>
                  <Pie data={donutData} dataKey="value" nameKey="name" innerRadius={64} outerRadius={92} paddingAngle={3}>
                    {donutData.map((entry, index) => (
                      <Cell key={`${entry.name}-${index}`} fill={getCategoryColor(entry.name, index)} />
                    ))}
                  </Pie>
                  <Tooltip formatter={(value) => formatRupiah(Number(value ?? 0))} />
                </PieChart>
              </ResponsiveContainer>
              <div className="donut-center-label">
                <span>Total Pengeluaran</span>
                <strong>{formatRupiah(monthExpense)}</strong>
              </div>
            </div>
            <div className="legend-list">
              {donutData.length ? donutData.map((entry, index) => (
                <div key={entry.name} className="legend-item">
                  <span className="dot" style={{ background: getCategoryColor(entry.name, index) }} />
                  <span className="legend-name">{entry.name}</span>
                  <strong className="legend-value">
                    {formatRupiah(entry.value)} ({entry.percent.toFixed(0)}%)
                  </strong>
                </div>
              )) : (
                <p className="empty-legend">Belum ada pengeluaran bulan ini.</p>
              )}
            </div>
          </div>
        </ChartCard>

        <ChartCard title="Transaksi Terbaru" subtitle="10 transaksi terakhir">
          <div className="table-wrap slim-table">
            <table>
              <thead>
                <tr>
                  <th>Tanggal</th>
                  <th>Keterangan</th>
                  <th>Kategori</th>
                  <th>Nominal</th>
                </tr>
              </thead>
              <tbody>
                {recentTransactions.length ? recentTransactions.map((item) => (
                  <tr key={item.id}>
                    <td className="date-cell">{formatDate(item.transaction_date)}</td>
                    <td className="desc-cell">{item.description}</td>
                    <td>
                      <CategoryBadge category={item.category} />
                    </td>
                    <td className={item.type === 'income' ? 'amount-income' : 'amount-expense'}>
                      {formatRupiah(Number(item.amount))}
                    </td>
                  </tr>
                )) : (
                  <tr>
                    <td colSpan={4} className="empty-cell">Belum ada transaksi.</td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </ChartCard>
      </div>
    </div>
  )
}

function TransactionPage({ type }: { type: TransactionType }) {
  const { user } = useAuth()
  const { workspace, transactions, addTransaction, updateTransaction, deleteTransaction } = useFinance()
  const [search, setSearch] = useState('')
  const [selectedMonth, setSelectedMonth] = useState(new Date().getMonth())
  const [selectedCategory, setSelectedCategory] = useState('Semua')
  const [page, setPage] = useState(1)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [errorMessage, setErrorMessage] = useState('')
  const [draft, setDraft] = useState<DraftTransaction>(emptyDraft)

  const categories = useMemo(() => getCategoriesByWorkspace(workspace, type), [workspace, type])
  const perPage = 5

  useEffect(() => {
    setSelectedCategory('Semua')
    setDraft({ ...emptyDraft, transaction_date: getTodayISO() })
    setEditingId(null)
    setErrorMessage('')
    setPage(1)
  }, [workspace, type])

  const filtered = useMemo(() => {
    const cleaned = transactions.filter((item) => item.type === type)

    return cleaned.filter((item) => {
      const dateMatches = selectedMonth === -1 || matchesMonth(item.transaction_date, selectedMonth, new Date().getFullYear())
      const categoryMatches = selectedCategory === 'Semua' || item.category === selectedCategory
      const searchMatches = !search || item.description.toLowerCase().includes(search.toLowerCase())
      return dateMatches && categoryMatches && searchMatches
    })
  }, [search, selectedCategory, selectedMonth, transactions, type])

  const pageCount = Math.max(1, Math.ceil(filtered.length / perPage))
  const pageItems = filtered.slice((page - 1) * perPage, page * perPage)

  useEffect(() => {
    setPage(1)
  }, [search, selectedCategory, selectedMonth])

  const resetForm = () => {
    setDraft({ ...emptyDraft, transaction_date: getTodayISO() })
    setEditingId(null)
    setErrorMessage('')
  }

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault()
    const amount = Number(draft.amount)

    if (!draft.transaction_date || !draft.description.trim() || !draft.category || amount <= 0) {
      setErrorMessage('Tanggal, nama, kategori, dan nominal wajib diisi dengan benar.')
      return
    }

    if (!user?.id) {
      setErrorMessage('Anda belum login.')
      return
    }

    const payload: Transaction = {
      id: editingId ?? generateId(),
      user_id: user.id,
      workspace,
      type,
      category: draft.category,
      description: draft.description.trim(),
      amount,
      transaction_date: draft.transaction_date,
      payment_method: type === 'expense' ? draft.payment_method : undefined,
      notes: draft.notes.trim(),
    }

    try {
      if (editingId) {
        await updateTransaction(editingId, payload)
      } else {
        await addTransaction(payload)
      }
      resetForm()
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Gagal menyimpan transaksi.')
    }
  }

  const handleEdit = (item: Transaction) => {
    setEditingId(item.id)
    setDraft({
      description: item.description,
      category: item.category,
      amount: String(item.amount),
      transaction_date: item.transaction_date,
      payment_method: item.payment_method ?? 'Cash',
      notes: item.notes ?? '',
    })
    setErrorMessage('')
  }

  const handleDelete = async (id: string) => {
    try {
      await deleteTransaction(id)
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Gagal menghapus transaksi.')
    }
  }

  return (
    <div className="page-box">
      <div className="page-header">
        <div>
          <div className="header-meta-row">
            <p className="section-label">{type === 'income' ? 'Pendapatan' : 'Pengeluaran'}</p>
            <span className={`workspace-badge ${workspace}`}>{workspaceLabels[workspace]}</span>
          </div>
          <h2>{type === 'income' ? 'Kelola pendapatan' : 'Kelola pengeluaran'}</h2>
        </div>
        {editingId ? (
          <button type="button" className="secondary-action-button small" onClick={() => resetForm()}>
            <X size={16} />
            Batal Edit
          </button>
        ) : null}
      </div>

      <div className="transaction-layout">
        <aside className="transaction-form-card">
          <h3 className="form-card-title">{editingId ? 'Edit' : 'Tambah'} {type === 'income' ? 'Pendapatan' : 'Pengeluaran'}</h3>

          <form className="transaction-form" onSubmit={handleSubmit}>
            <div className={type === 'expense' ? 'form-row-two-cols' : 'form-row-single'}>
              <label>
                <span>Tanggal</span>
                <input type="date" value={draft.transaction_date} onChange={(event) => setDraft({ ...draft, transaction_date: event.target.value })} required />
              </label>

              {type === 'expense' ? (
                <label>
                  <span>Metode pembayaran</span>
                  <select value={draft.payment_method} onChange={(event) => setDraft({ ...draft, payment_method: event.target.value })} required>
                    {paymentMethods.map((method) => (
                      <option key={method} value={method}>{method}</option>
                    ))}
                  </select>
                </label>
              ) : null}
            </div>

            <label>
              <span>Nama {type === 'income' ? 'Pendapatan' : 'Pengeluaran'}</span>
              <input
                type="text"
                value={draft.description}
                onChange={(event) => setDraft({ ...draft, description: event.target.value })}
                placeholder={
                  workspace === 'sekolah'
                    ? type === 'income'
                      ? 'Dana BOS tahap 1'
                      : 'Pembelian ATK'
                    : type === 'income'
                      ? 'Gaji bulanan'
                      : 'Makan siang'
                }
                required
              />
            </label>

            <label>
              <span>Kategori</span>
              <select value={draft.category} onChange={(event) => setDraft({ ...draft, category: event.target.value })} required>
                <option value="">Pilih kategori</option>
                {categories.map((category) => (
                  <option key={category} value={category}>{category}</option>
                ))}
              </select>
            </label>

            <label>
              <span>Nominal</span>
              <div className="currency-input-wrap">
                <span className="currency-prefix">Rp</span>
                <input
                  type="text"
                  inputMode="numeric"
                  value={formatThousandInput(draft.amount)}
                  onChange={(event) => setDraft({ ...draft, amount: parseThousandInput(event.target.value) })}
                  placeholder="100.000"
                  required
                />
              </div>
            </label>

            <label>
              <span>Catatan</span>
              <textarea rows={2} value={draft.notes} onChange={(event) => setDraft({ ...draft, notes: event.target.value })} placeholder="Opsional" />
            </label>

            {errorMessage ? <div className="error-box">{errorMessage}</div> : null}

            <button type="submit" className="primary-button">
              {editingId ? 'Update' : 'Simpan'}
            </button>
          </form>
        </aside>

        <div className="transaction-table-card">
          <div className="table-toolbar">
            <label className="search-box">
              <Search size={16} />
              <input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Pencarian" />
            </label>

            <select value={selectedMonth} onChange={(event) => setSelectedMonth(Number(event.target.value))}>
              <option value={-1}>Semua bulan</option>
              {monthNames.map((name, index) => (
                <option key={name} value={index}>{name}</option>
              ))}
            </select>

            <select value={selectedCategory} onChange={(event) => setSelectedCategory(event.target.value)}>
              <option value="Semua">Semua kategori</option>
              {categories.map((category) => (
                <option key={category} value={category}>{category}</option>
              ))}
            </select>
          </div>

          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Tanggal</th>
                  <th>Nama</th>
                  <th>Kategori</th>
                  <th>Nominal</th>
                  <th>Aksi</th>
                </tr>
              </thead>
              <tbody>
                {pageItems.length ? pageItems.map((item) => (
                  <tr key={item.id}>
                    <td className="date-cell">{formatDate(item.transaction_date)}</td>
                    <td className="desc-cell">{item.description}</td>
                    <td>
                      <CategoryBadge category={item.category} />
                    </td>
                    <td className={item.type === 'income' ? 'amount-income' : 'amount-expense'}>{formatRupiah(Number(item.amount))}</td>
                    <td>
                      <div className="row-actions">
                        <button type="button" className="icon-button" onClick={() => handleEdit(item)}>
                          <Pencil size={15} />
                        </button>
                        <button type="button" className="icon-button danger" onClick={() => handleDelete(item.id)}>
                          <Trash2 size={15} />
                        </button>
                      </div>
                    </td>
                  </tr>
                )) : (
                  <tr>
                    <td colSpan={5} className="empty-cell">Tidak ada data transaksi.</td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>

          <div className="pagination-row">
            <button type="button" onClick={() => setPage((value) => Math.max(1, value - 1))} disabled={page === 1}>Sebelumnya</button>
            <span>Halaman {page} / {pageCount}</span>
            <button type="button" onClick={() => setPage((value) => Math.min(pageCount, value + 1))} disabled={page === pageCount}>Berikutnya</button>
          </div>
        </div>
      </div>
    </div>
  )
}

function IncomePage() {
  return <TransactionPage type="income" />
}

function ExpensePage() {
  return <TransactionPage type="expense" />
}

function SettingsPage() {
  const { user, updateProfile, updatePassword, logout } = useAuth()
  const [name, setName] = useState(user?.full_name ?? '')
  const [password, setPassword] = useState('')
  const [message, setMessage] = useState('')

  useEffect(() => {
    setName(user?.full_name ?? '')
  }, [user])

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    if (!name.trim()) {
      setMessage('Nama pengguna wajib diisi.')
      return
    }

    try {
      await updateProfile(name)
      if (password.trim()) {
        await updatePassword(password)
      }
      setMessage('Profil berhasil diperbarui.')
    } catch (err) {
      setMessage(err instanceof Error ? err.message : 'Gagal memperbarui profil.')
    }
  }

  return (
    <div className="settings-page">
      <div className="settings-card">
        <h2>Pengaturan akun</h2>
        <form className="settings-form" onSubmit={submit}>
          <label>
            <span>Nama pengguna</span>
            <input type="text" value={name} onChange={(event) => setName(event.target.value)} />
          </label>

          <label>
            <span>Email</span>
            <input type="email" value={user?.email ?? ''} readOnly />
          </label>

          <label>
            <span>Password baru</span>
            <input type="password" value={password} onChange={(event) => setPassword(event.target.value)} placeholder="Kosongkan bila tidak diubah" />
          </label>

          {message ? <div className="success-box">{message}</div> : null}

          <div className="settings-actions">
            <button type="submit" className="primary-button">Simpan perubahan</button>
            <button type="button" className="secondary-button" onClick={logout}>Logout</button>
          </div>
        </form>
      </div>
    </div>
  )
}

function AppRoutes() {
  return (
    <Routes>
      <Route path="/login" element={<LoginPage />} />
      <Route path="/register" element={<RegisterPage />} />
      <Route path="/forgot-password" element={<ForgotPasswordPage />} />

      <Route path="/" element={<ProtectedRoute><AppLayout /></ProtectedRoute>}>
        <Route index element={<DashboardPage />} />
        <Route path="income" element={<IncomePage />} />
        <Route path="expense" element={<ExpensePage />} />
        <Route path="settings" element={<SettingsPage />} />
      </Route>

      <Route path="*" element={<Navigate to="/login" replace />} />
    </Routes>
  )
}

function App() {
  return (
    <AuthProvider>
      <FinanceProvider>
        <BrowserRouter>
          <AppRoutes />
        </BrowserRouter>
      </FinanceProvider>
    </AuthProvider>
  )
}

function StatCard({
  title,
  value,
  tone,
  icon: Icon,
  isNegative = false,
}: {
  title: string
  value: string
  tone: 'neutral' | 'income' | 'expense'
  icon: LucideIcon
  isNegative?: boolean
}) {
  return (
    <div className={`stat-card ${tone}`}>
      <div className="stat-card-top">
        <span>{title}</span>
        <div className={`stat-icon-circle ${tone}`}>
          <Icon size={20} />
        </div>
      </div>
      <strong className={isNegative ? 'stat-value-negative' : `stat-value-${tone}`}>{value}</strong>
    </div>
  )
}

function CategoryBadge({ category }: { category: string }) {
  const color = getCategoryColor(category)
  return (
    <span
      className="category-pill"
      style={{
        backgroundColor: `${color}16`,
        borderColor: `${color}36`,
        color,
      }}
    >
      <span className="category-pill-dot" style={{ backgroundColor: color }} />
      {category}
    </span>
  )
}

function ChartCard({ title, subtitle, children }: { title: string; subtitle: string; children: ReactNode }) {
  return (
    <div className="chart-card">
      <div className="chart-header">
        <div>
          <h3>{title}</h3>
          <small>{subtitle}</small>
        </div>
      </div>
      {children}
    </div>
  )
}

function matchesMonth(dateValue: string, month: number, year: number) {
  const date = new Date(dateValue)
  return date.getMonth() === month && date.getFullYear() === year
}

function buildDailySeries(items: Transaction[], year: number, month: number) {
  const days = getDaysInMonth(year, month)
  const dailyMap = new Map<string, number>()

  items.forEach((item) => {
    const date = new Date(item.transaction_date)
    if (date.getFullYear() !== year || date.getMonth() !== month) return
    const key = date.getDate().toString()
    dailyMap.set(key, (dailyMap.get(key) ?? 0) + Math.max(0, Number(item.amount || 0)))
  })

  return Array.from({ length: days }, (_, index) => {
    const day = index + 1
    const amount = Math.max(0, dailyMap.get(String(day)) ?? 0)
    return {
      label: `${day}`,
      amount,
    }
  })
}

function formatDate(dateValue: string) {
  const date = new Date(dateValue)
  return date.toLocaleDateString('id-ID', { day: '2-digit', month: '2-digit', year: 'numeric' })
}

function formatCompact(value: number) {
  if (value >= 1000000) {
    const millions = value / 1000000
    return `Rp${Number.isInteger(millions) ? millions : millions.toFixed(1)}jt`
  }
  return `Rp${Math.round(value / 1000)}k`
}

function parseThousandInput(raw: string) {
  const digitsOnly = raw.replace(/\D/g, '').replace(/^0+/, '')
  return digitsOnly
}

function formatThousandInput(digitsOnly: string) {
  const cleaned = parseThousandInput(digitsOnly)
  if (!cleaned) return ''
  return new Intl.NumberFormat('id-ID').format(Number(cleaned))
}

export default App

if (isSupabaseConfigured && supabase) {
  console.info('Supabase initialized.')
}
