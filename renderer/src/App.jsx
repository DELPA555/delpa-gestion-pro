import { HashRouter, Routes, Route, Navigate, useLocation } from 'react-router-dom'
import { AnimatePresence } from 'framer-motion'
import { Toaster } from 'sonner'
import { useEffect, useRef, useState, useCallback, Component, lazy, Suspense } from 'react'
import { AuthProvider, useAuth } from './context/AuthContext'
import Layout from './components/layout/Layout'
// Login/Activación/SetupWizard van eager (parte del arranque, sin flash de spinner).
import Login from './pages/Login'
import ActivationScreen from './pages/ActivationScreen'
import SetupWizard from './pages/SetupWizard'
import Onboarding from './components/Onboarding'
// Páginas del router: lazy → se dividen en chunks y se cargan al navegar (bundle inicial más liviano).
const Dashboard = lazy(() => import('./pages/Dashboard'))
const Products = lazy(() => import('./pages/Products'))
const Sales = lazy(() => import('./pages/Sales'))
const Clients = lazy(() => import('./pages/Clients'))
const Accounts = lazy(() => import('./pages/Accounts'))
const Suppliers = lazy(() => import('./pages/Suppliers'))
const Purchases = lazy(() => import('./pages/Purchases'))
const CashBox = lazy(() => import('./pages/CashBox'))
const CashBoxHistory = lazy(() => import('./pages/CashBoxHistory'))
const MainCashBox = lazy(() => import('./pages/MainCashBox'))
const Expenses = lazy(() => import('./pages/Expenses'))
const Reports = lazy(() => import('./pages/Reports'))
const Informes = lazy(() => import('./pages/Informes'))
const Invoices = lazy(() => import('./pages/Invoices'))
const Audit = lazy(() => import('./pages/Audit'))
const Settings = lazy(() => import('./pages/Settings'))
const Orders = lazy(() => import('./pages/Orders'))
const Sucursales = lazy(() => import('./pages/Sucursales'))
const Inventory = lazy(() => import('./pages/Inventory'))
const Valorizacion = lazy(() => import('./pages/Valorizacion'))
const Senas = lazy(() => import('./pages/Senas'))
const Creditos = lazy(() => import('./pages/Creditos'))
const StockEntry = lazy(() => import('./pages/StockEntry'))
const StockEgreso = lazy(() => import('./pages/StockEgreso'))
const StockMovements = lazy(() => import('./pages/StockMovements'))
const Remitos = lazy(() => import('./pages/Remitos'))
const SupplierOrders = lazy(() => import('./pages/SupplierOrders'))
const Vouchers = lazy(() => import('./pages/Vouchers'))
const Consignment = lazy(() => import('./pages/Consignment'))
const Promotions = lazy(() => import('./pages/Promotions'))
import { api } from './lib/api'
import { toast } from 'sonner'

// Fallback mientras carga el chunk de una página.
function PageLoading() {
  return (
    <div className="flex flex-col items-center justify-center gap-3 h-[60vh]">
      <div className="w-8 h-8 border-4 border-zinc-800 border-t-accent rounded-full animate-spin" />
      <p className="text-sm text-zinc-400">Cargando...</p>
    </div>
  )
}

class PageErrorBoundary extends Component {
  constructor(props) { super(props); this.state = { error: null } }
  static getDerivedStateFromError(e) { return { error: e } }
  componentDidCatch(e) {
    console.error('[PageErrorBoundary]', e)
    try { api.techLogs.log({ level: 'error', module: 'ui', message: e?.message || String(e), detail: e?.stack || '' }) } catch {}
  }
  render() {
    if (this.state.error) {
      return (
        <div className="p-10 text-center space-y-3">
          <p className="text-red-400 font-bold text-sm">Error al cargar la página</p>
          <p className="text-zinc-500 text-xs font-mono">{this.state.error?.message}</p>
          <button onClick={() => this.setState({ error: null })}
            className="text-xs text-accent hover:underline">Reintentar</button>
        </div>
      )
    }
    return this.props.children
  }
}

const SESSION_TIMEOUT_MS = 30 * 60 * 1000 // 30 minutos

function AnimatedRoutes() {
  const location = useLocation()
  const { user } = useAuth()
  const isAdmin = user?.role === 'admin'

  return (
    <AnimatePresence mode="wait">
      <Suspense fallback={<PageLoading />}>
      <Routes location={location} key={location.pathname}>
        <Route path="/" element={<Navigate to="/ventas" replace />} />
        <Route path="/ventas"       element={<PageErrorBoundary><Sales /></PageErrorBoundary>} />
        <Route path="/clientes"     element={<PageErrorBoundary><Clients /></PageErrorBoundary>} />
        <Route path="/productos"    element={<PageErrorBoundary><Products /></PageErrorBoundary>} />
        <Route path="/ingreso"      element={<PageErrorBoundary><StockEntry /></PageErrorBoundary>} />
        <Route path="/egresos"      element={<PageErrorBoundary><StockEgreso /></PageErrorBoundary>} />
        <Route path="/caja"         element={<PageErrorBoundary><CashBox /></PageErrorBoundary>} />
        <Route path="/pedidos"      element={<PageErrorBoundary><Orders /></PageErrorBoundary>} />
        <Route path="/senas"        element={<PageErrorBoundary><Senas /></PageErrorBoundary>} />
        <Route path="/gastos"       element={<PageErrorBoundary><Expenses /></PageErrorBoundary>} />
        {isAdmin && <>
          <Route path="/dashboard"    element={<PageErrorBoundary><Dashboard /></PageErrorBoundary>} />
          <Route path="/cuentas"      element={<PageErrorBoundary><Accounts /></PageErrorBoundary>} />
          <Route path="/proveedores"  element={<PageErrorBoundary><Suppliers /></PageErrorBoundary>} />
          <Route path="/compras"      element={<PageErrorBoundary><Purchases /></PageErrorBoundary>} />
          <Route path="/caja-grande"  element={<PageErrorBoundary><MainCashBox /></PageErrorBoundary>} />
          <Route path="/historial-cierres" element={<PageErrorBoundary><CashBoxHistory /></PageErrorBoundary>} />
          <Route path="/reportes"     element={<PageErrorBoundary><Reports /></PageErrorBoundary>} />
          <Route path="/informes"     element={<PageErrorBoundary><Informes /></PageErrorBoundary>} />
          <Route path="/facturacion"  element={<PageErrorBoundary><Invoices /></PageErrorBoundary>} />
          <Route path="/auditoria"    element={<PageErrorBoundary><Audit /></PageErrorBoundary>} />
          <Route path="/sucursales"   element={<PageErrorBoundary><Sucursales /></PageErrorBoundary>} />
          <Route path="/inventario"   element={<PageErrorBoundary><Inventory /></PageErrorBoundary>} />
          <Route path="/movimientos"  element={<PageErrorBoundary><StockMovements /></PageErrorBoundary>} />
          <Route path="/valorizacion" element={<PageErrorBoundary><Valorizacion /></PageErrorBoundary>} />
          <Route path="/creditos"     element={<PageErrorBoundary><Creditos /></PageErrorBoundary>} />
          <Route path="/configuracion" element={<PageErrorBoundary><Settings /></PageErrorBoundary>} />
          <Route path="/remitos"      element={<PageErrorBoundary><Remitos /></PageErrorBoundary>} />
          <Route path="/reposicion"   element={<PageErrorBoundary><SupplierOrders /></PageErrorBoundary>} />
          <Route path="/vales"        element={<PageErrorBoundary><Vouchers /></PageErrorBoundary>} />
          <Route path="/promociones"  element={<PageErrorBoundary><Promotions /></PageErrorBoundary>} />
          <Route path="/consignacion" element={<PageErrorBoundary><Consignment /></PageErrorBoundary>} />
        </>}
        <Route path="*" element={<Navigate to="/ventas" replace />} />
      </Routes>
      </Suspense>
    </AnimatePresence>
  )
}

function SessionTimeoutWatcher() {
  const { user, logout } = useAuth()
  const lastActivity = useRef(Date.now())

  const resetTimer = useCallback(() => { lastActivity.current = Date.now() }, [])

  useEffect(() => {
    if (!user) return
    const events = ['mousemove', 'keydown', 'mousedown', 'touchstart', 'scroll']
    events.forEach(e => window.addEventListener(e, resetTimer, { passive: true }))

    const check = setInterval(() => {
      if (Date.now() - lastActivity.current > SESSION_TIMEOUT_MS) {
        logout()
      }
    }, 60_000)

    return () => {
      events.forEach(e => window.removeEventListener(e, resetTimer))
      clearInterval(check)
    }
  }, [user, logout, resetTimer])

  return null
}

// ── Modal Changelog / "¿Qué hay de nuevo?" ───────────────────────────────────

function ChangelogModal() {
  const [entry, setEntry]  = useState(null)
  const [ver,   setVer]    = useState('')
  const [open,  setOpen]   = useState(false)

  useEffect(() => {
    const t = setTimeout(() => {
      api.app.changelog().then(res => {
        if (res?.show) { setEntry(res.entry); setVer(res.version); setOpen(true) }
      }).catch(() => {})
    }, 3000)
    return () => clearTimeout(t)
  }, [])

  const cerrar = () => {
    setOpen(false)
    api.app.markChangelogSeen().catch(() => {})
  }

  if (!open || !entry) return null
  return (
    <div className="fixed inset-0 z-[200] flex items-center justify-center bg-black/70 p-4">
      <div className="bg-card border border-border rounded-2xl w-full max-w-md shadow-2xl">
        <div className="px-6 py-5 border-b border-border">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-accent/20 flex items-center justify-center text-accent text-lg">🎉</div>
            <div>
              <h2 className="font-bold text-white text-base">¿Qué hay de nuevo en v{ver}?</h2>
              {entry.titulo && <p className="text-xs text-accent font-medium">{entry.titulo}</p>}
              {entry.fecha && <p className="text-xs text-zinc-500">{entry.fecha}</p>}
            </div>
          </div>
        </div>
        <div className="px-6 py-4 max-h-72 overflow-y-auto space-y-4">
          {entry.mejoras?.length > 0 && (
            <div>
              <p className="text-xs font-semibold text-accent uppercase tracking-wider mb-2">✨ Mejoras</p>
              <ul className="space-y-1.5">
                {entry.mejoras.map((m, i) => (
                  <li key={i} className="flex items-start gap-2 text-sm text-zinc-300">
                    <span className="text-accent mt-0.5 shrink-0">→</span>{m}
                  </li>
                ))}
              </ul>
            </div>
          )}
          {entry.correcciones?.length > 0 && (
            <div>
              <p className="text-xs font-semibold text-green-400 uppercase tracking-wider mb-2">🔧 Correcciones</p>
              <ul className="space-y-1.5">
                {entry.correcciones.map((c, i) => (
                  <li key={i} className="flex items-start gap-2 text-sm text-zinc-400">
                    <span className="text-green-500 mt-0.5 shrink-0">✓</span>{c}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
        <div className="px-6 py-4 border-t border-border flex justify-end">
          <button onClick={cerrar}
            className="btn-primary no-drag px-6 py-2.5 rounded-xl text-sm font-semibold">
            Entendido 👍
          </button>
        </div>
      </div>
    </div>
  )
}

function AppContent() {
  const { user, loading, logout } = useAuth()
  const [licenseInfo, setLicenseInfo] = useState(null) // null = checking

  const checkLicense = useCallback(() => {
    api.license.status()
      .then(s => {
        setLicenseInfo(s)
        window.__licenseInfo = s
        window.dispatchEvent(new CustomEvent('license:updated', { detail: s }))
      })
      .catch(() => {
        const fallback = { status: 'trial', daysRemaining: 20 }
        setLicenseInfo(fallback)
        window.__licenseInfo = fallback
      })
  }, [])

  useEffect(() => { checkLicense() }, [checkLicense])

  // Re-chequeo silencioso cada 24hs. Si la licencia venció mientras la app está abierta,
  // AVISA pero NO cierra la sesión abruptamente (el bloqueo se aplica al reiniciar).
  useEffect(() => {
    const id = setInterval(() => {
      api.license.status().then(s => {
        if (s?.status === 'expired' && licenseInfo?.status !== 'expired') {
          toast.error('Tu licencia venció. Contactá a tu distribuidor. (Podés seguir hasta reiniciar la app.)', { duration: 12000 })
        }
      }).catch(() => {})
    }, 24 * 60 * 60 * 1000)
    return () => clearInterval(id)
  }, [licenseInfo?.status])

  useEffect(() => {
    const unsubStatus = window.electron.on('updater:status', ({ type, version }) => {
      if (type === 'downloading') {
        toast.loading(`Descargando v${version}...`, { id: 'updater', duration: Infinity })
      } else if (type === 'downloaded') {
        toast.success('Actualización descargada — reiniciando...', { id: 'updater', duration: 4000 })
      }
    })
    const unsubProgress = window.electron.on('updater:progress', ({ percent }) => {
      toast.loading(`Descargando actualización... ${percent}%`, { id: 'updater', duration: Infinity })
    })
    return () => { unsubStatus(); unsubProgress() }
  }, [])

  if (loading || licenseInfo === null) {
    return (
      <div className="h-screen w-screen bg-surface flex items-center justify-center">
        <div className="text-zinc-500 text-sm animate-pulse">Cargando...</div>
      </div>
    )
  }

  // Hard block: expired trial OR subscription expired > GRACE_DAYS
  if (licenseInfo.status === 'expired') {
    return (
      <ActivationScreen
        hardwareId={licenseInfo.hardwareId || ''}
        reason={licenseInfo.reason || 'subscription'}
        trialDays={licenseInfo.trialDays}
        expiryDisplay={licenseInfo.expiryDisplay}
        onActivated={checkLicense}
      />
    )
  }

  if (!user) return <Login />

  return (
    <SetupWizard>
    <HashRouter>
      <SessionTimeoutWatcher />
      <ChangelogModal />
      <Onboarding />
      <Layout licenseInfo={licenseInfo}>
        <AnimatedRoutes />
      </Layout>
      <Toaster
        theme="dark"
        position="bottom-right"
        richColors
        duration={2000}
        toastOptions={{
          style: { background: '#141414', border: '1px solid #2a2a2a', color: '#f0f0f0' },
        }}
      />
    </HashRouter>
    </SetupWizard>
  )
}

export default function App() {
  return (
    <AuthProvider>
      <AppContent />
    </AuthProvider>
  )
}
