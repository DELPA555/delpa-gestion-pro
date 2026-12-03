import { useState, useEffect, useRef } from 'react'
import { AlertTriangle, X, MessageCircle, GraduationCap } from 'lucide-react'
import TitleBar from './TitleBar'
import Sidebar from './Sidebar'
import { SUPPORT, waLink, openExternal } from '@/lib/support'
import { api } from '@/lib/api'
import Tour from '@/components/Tour'
import TrainingBanner from '@/components/TrainingBanner'
import { MAIN_TOUR, MODULE_TOURS } from '@/lib/tourSteps'
import { RUBROS } from '@/lib/rubros'

const ACCENT = '#e91e8c'

// Orquesta el tour: auto-inicio la primera vez + escucha 'tour:start' (principal o por módulo).
function TourHost() {
  const [steps, setSteps] = useState(null)
  const [isMain, setIsMain] = useState(false)
  const [askModal, setAskModal] = useState(false)
  const [rubroModal, setRubroModal] = useState(false)   // selección de rubro (antes del tour)
  const activeRef = useRef(false)   // ¿hay un tour abierto ya? (evita abrir dos)

  useEffect(() => {
    // Auto-inicio: solo si nunca vio ni saltó el tour principal. Antes del tour, si el
    // negocio todavía no eligió rubro, pedimos el rubro primero (obligatorio).
    Promise.all([api.settings.get('tour_completed'), api.settings.get('tour_skipped'), api.settings.get('rubro')])
      .then(([done, skipped, rubro]) => {
        if (done === '1' || skipped === '1') return
        if (!rubro) setRubroModal(true)   // elige rubro → luego el tour
        else setAskModal(true)
      })
      .catch(() => {})
    const onStart = (e) => {
      // Guard: si ya hay un tour activo, no abrimos otro encima.
      if (activeRef.current) { console.log('[Tour] ya hay un tour activo — se ignora tour:start'); return }
      const mod = e.detail?.module
      if (mod && MODULE_TOURS[mod]) { activeRef.current = true; setIsMain(false); setSteps(MODULE_TOURS[mod]) }
      else { activeRef.current = true; setIsMain(true); setSteps(MAIN_TOUR) }
    }
    window.addEventListener('tour:start', onStart)
    return () => window.removeEventListener('tour:start', onStart)
  }, [])

  const startMain = () => { setAskModal(false); activeRef.current = true; setIsMain(true); setSteps(MAIN_TOUR) }
  const laterMain = () => { setAskModal(false); api.settings.set('tour_skipped', '1').catch(() => {}) }
  // Al elegir el rubro: se guarda y RECIÉN ahí se ofrece el tour.
  const chooseRubro = (v) => { api.settings.set('rubro', v).catch(() => {}); setRubroModal(false); setAskModal(true) }

  const close = (reason) => {
    if (isMain) {
      api.settings.set('tour_completed', '1').catch(() => {})
      if (reason === 'skip') api.settings.set('tour_skipped', '1').catch(() => {})
    }
    activeRef.current = false
    setSteps(null)
  }

  return (
    <>
      {rubroModal && (
        <div className="fixed inset-0 z-[100000] flex items-center justify-center bg-black/70 p-4">
          <div className="w-full max-w-lg rounded-2xl border border-border bg-zinc-900 p-6">
            <h3 className="text-xl font-bold text-white text-center">¿A qué se dedica tu negocio?</h3>
            <p className="mt-1.5 mb-5 text-sm text-zinc-400 text-center">Vamos a personalizar el sistema según tu rubro</p>
            <div className="space-y-2">
              {RUBROS.map((r) => (
                <button key={r.v} onClick={() => chooseRubro(r.v)}
                  className="no-drag w-full text-left rounded-xl border border-border bg-zinc-900 px-4 py-3 transition-colors hover:border-accent hover:bg-white/5">
                  <div className="text-sm font-semibold text-white">{r.label}</div>
                  <div className="mt-0.5 text-xs text-zinc-500">{r.desc}</div>
                </button>
              ))}
            </div>
          </div>
        </div>
      )}
      {askModal && (
        <div className="fixed inset-0 z-[100000] flex items-center justify-center bg-black/70 p-4">
          <div className="w-full max-w-sm rounded-2xl border p-6 text-center" style={{ background: '#181818', borderColor: ACCENT }}>
            <div className="mx-auto mb-3 flex h-14 w-14 items-center justify-center rounded-2xl" style={{ background: ACCENT + '22', color: ACCENT }}>
              <GraduationCap size={28} />
            </div>
            <h3 className="text-xl font-bold text-white">¿Hacemos un recorrido rápido?</h3>
            <p className="mt-2 text-sm text-zinc-400">Te mostramos en un par de minutos todo lo que podés hacer con DELPA. Podés salir cuando quieras.</p>
            <div className="mt-5 flex gap-2">
              <button onClick={laterMain} className="flex-1 rounded-lg border border-zinc-700 py-2.5 text-sm font-semibold text-zinc-300 hover:bg-white/5">Ahora no</button>
              <button onClick={startMain} className="flex-1 rounded-lg py-2.5 text-sm font-bold text-white" style={{ background: ACCENT }}>Sí, mostrame</button>
            </div>
          </div>
        </div>
      )}
      <Tour open={!!steps} steps={steps || []} onClose={close} />
    </>
  )
}

function LicenseBanner({ licenseInfo }) {
  const [dismissed, setDismissed] = useState(false)
  const [info, setInfo] = useState(licenseInfo)

  useEffect(() => {
    setInfo(licenseInfo)
    setDismissed(false)
  }, [licenseInfo?.status, licenseInfo?.daysRemaining])

  useEffect(() => {
    const handler = (e) => { setInfo(e.detail); setDismissed(false) }
    window.addEventListener('license:updated', handler)
    return () => window.removeEventListener('license:updated', handler)
  }, [])

  if (dismissed) return null

  const status = info?.status
  const daysRemaining = info?.daysRemaining ?? 0

  // Grace period: subscription expired 1-3 days ago
  if (status === 'grace') {
    const overdue = info?.daysOverdue || 0
    const daysLeft = Math.max(0, 3 - overdue)
    return (
      <div className="bg-red-950/80 border-b border-red-500/30 px-4 py-2 flex items-center gap-3 shrink-0">
        <AlertTriangle size={14} className="text-red-400 shrink-0" />
        <p className="text-xs text-red-300 flex-1">
          <span className="font-semibold">Licencia vencida el {info.expiryDisplay}.</span>
          {' '}Período de gracia: {daysLeft} día{daysLeft !== 1 ? 's' : ''} restante{daysLeft !== 1 ? 's' : ''}.
          {' '}Contactá a tu proveedor para renovar.
        </p>
        <button onClick={() => setDismissed(true)} className="text-red-500 hover:text-red-300 shrink-0">
          <X size={13} />
        </button>
      </div>
    )
  }

  // Trial mode: only show warning when ≤ 7 days left
  if (status === 'trial' && daysRemaining <= 7) {
    const isUrgent = daysRemaining <= 3
    const cls = isUrgent
      ? 'bg-red-950/80 border-red-500/30 text-red-300'
      : 'bg-amber-950/80 border-amber-500/30 text-amber-300'
    return (
      <div className={`${cls} border-b px-4 py-2 flex items-center gap-3 shrink-0`}>
        <AlertTriangle size={14} className="shrink-0" />
        <p className="text-xs flex-1">
          <span className="font-semibold">Período de prueba: {daysRemaining} día{daysRemaining !== 1 ? 's' : ''} restante{daysRemaining !== 1 ? 's' : ''}.</span>
          {' '}¿Querés continuar usando DELPA? Contactanos: 📱 {SUPPORT.phoneDisplay}
        </p>
        <button
          onClick={() => openExternal(waLink())}
          className="shrink-0 flex items-center gap-1.5 bg-accent hover:bg-accent-hover text-white text-xs font-semibold px-3 py-1.5 rounded-lg no-drag transition-colors"
        >
          <MessageCircle size={13} /> Abrir WhatsApp
        </button>
        <button onClick={() => setDismissed(true)} className="shrink-0 opacity-60 hover:opacity-100">
          <X size={13} />
        </button>
      </div>
    )
  }

  // Active subscription: warning at ≤ 7 days before expiry
  if (status === 'active' && daysRemaining <= 7) {
    const isUrgent = daysRemaining <= 3
    const cls = isUrgent
      ? 'bg-red-950/80 border-red-500/30 text-red-300'
      : 'bg-amber-950/80 border-amber-500/30 text-amber-300'
    return (
      <div className={`${cls} border-b px-4 py-2 flex items-center gap-3 shrink-0`}>
        <AlertTriangle size={14} className="shrink-0" />
        <p className="text-xs flex-1">
          <span className="font-semibold">Tu licencia vence en {daysRemaining} día{daysRemaining !== 1 ? 's' : ''}</span>
          {info?.expiryDisplay ? ` (${info.expiryDisplay})` : ''}.
          {' '}Contactá a tu proveedor para renovar.
        </p>
        <button onClick={() => setDismissed(true)} className="shrink-0 opacity-60 hover:opacity-100">
          <X size={13} />
        </button>
      </div>
    )
  }

  return null
}

export default function Layout({ children, licenseInfo }) {
  return (
    <div className="flex flex-col h-screen bg-surface overflow-hidden">
      <TitleBar />
      <LicenseBanner licenseInfo={licenseInfo} />
      <TrainingBanner />
      <div className="flex flex-1 overflow-hidden">
        <Sidebar />
        <main className="flex-1 overflow-y-auto overflow-x-hidden">
          {children}
        </main>
      </div>
      <TourHost />
      {/* Footer: soporte siempre visible */}
      <div className="shrink-0 border-t border-border bg-surface px-4 py-1 flex items-center justify-center gap-1.5 text-[11px] text-zinc-600">
        <span>Soporte:</span>
        <button onClick={() => openExternal(waLink())} className="hover:text-accent transition-colors no-drag">📱 {SUPPORT.phoneDisplay}</button>
        <span className="text-zinc-700">|</span>
        <button onClick={() => openExternal(SUPPORT.webUrl)} className="hover:text-accent transition-colors no-drag">{SUPPORT.web}</button>
      </div>
    </div>
  )
}
