import { useState, useEffect, useCallback, useRef, useLayoutEffect } from 'react'
import QRCodeLib from 'qrcode'
import { motion } from 'framer-motion'
import { toast } from 'sonner'
import { Building2, Ruler, Tag, CreditCard, X, Plus, Cloud, RefreshCw, Unlink, Upload, Users, Percent, Mail, ShieldCheck, CheckCircle, AlertCircle, Store, ArrowLeftRight, UserCog, Eye, EyeOff, Trash2, Edit3, ShieldAlert, Gift, Copy, QrCode, Printer, FileText, DollarSign, Send, Lock, FolderOpen, ArrowUpCircle, ExternalLink, Download, MessageCircle, Globe, HelpCircle, GraduationCap, Network, Warehouse, Boxes, ScrollText, ToggleRight } from 'lucide-react'
import { api } from '@/lib/api'
import { MODULES, moduleKey, isModuleEnabled } from '@/lib/modules'
import { RUBROS, DEFAULT_RUBRO } from '@/lib/rubros'
import { cn, formatDateTime } from '@/lib/utils'
import { SUPPORT, waLink, mailtoLink, openExternal } from '@/lib/support'
import PageHeader from '@/components/shared/PageHeader'
import Modal from '@/components/shared/Modal'
import HelpButton from '@/components/HelpButton'
import GuideModal from '@/components/GuideModal'
import { EMAIL_GUIDE, AFIP_GUIDE } from '@/lib/guideSteps'
import { useAuth } from '@/context/AuthContext'
import { FONT_SIZES, FONT_FAMILIES, DEFAULT_APPEARANCE, applyAppearance, readAppearance, saveAppearance } from '@/lib/appearance'

const TAB_GROUPS = [
  {
    label: 'General',
    items: [
      { id: 'business',     label: 'Negocio',      Icon: Building2 },
      { id: 'sizes',        label: 'Talles',        Icon: Ruler },
      { id: 'categories',   label: 'Categorías',   Icon: Tag },
      { id: 'sellers',      label: 'Vendedoras',    Icon: Users },
      { id: 'usuarios',     label: 'Usuarios',      Icon: UserCog },
      { id: 'seguridad',    label: 'Seguridad',     Icon: ShieldCheck },
      { id: 'apariencia',   label: 'Apariencia',    Icon: Eye },
    ],
  },
  {
    label: 'Comercial',
    items: [
      { id: 'rubro',        label: 'Rubro del negocio', Icon: Building2 },
      { id: 'surcharges',   label: 'Recargos',      Icon: Percent },
      { id: 'fidelizacion', label: 'Fidelización',  Icon: Gift },
      { id: 'gastosfijos',  label: 'Gastos Fijos',  Icon: DollarSign },
      { id: 'red',          label: 'Red de locales', Icon: Network },
    ],
  },
  {
    label: 'Integraciones',
    items: [
      { id: 'email',        label: 'Email',         Icon: Mail },
      { id: 'afip',         label: 'AFIP',          Icon: ShieldCheck, mod: 'afip' },
      { id: 'tiendanube',   label: 'Tienda Nube',   Icon: Store, mod: 'tiendanube' },
      { id: 'mercadopago',  label: 'Mercado Pago',  Icon: QrCode },
      { id: 'payments',     label: 'Pagos & Drive', Icon: CreditCard },
    ],
  },
  {
    label: 'Sistema',
    items: [
      { id: 'modulos',           label: 'Módulos activos', Icon: ToggleRight, adminOnly: true },
      { id: 'licencia',          label: 'Licencia',        Icon: ShieldAlert },
      { id: 'multicaja',         label: 'Multi-caja',      Icon: Network, adminOnly: true, mod: 'multicaja' },
      { id: 'portal',            label: 'Portal web',      Icon: Globe, adminOnly: true },
      { id: 'actualizaciones',   label: 'Actualizaciones', Icon: ArrowUpCircle },
      { id: 'logstecnicos',      label: 'Logs técnicos',   Icon: ScrollText, adminOnly: true },
      { id: 'ayuda',             label: 'Tutorial y ayuda', Icon: HelpCircle },
      { id: 'reseteo',           label: 'Datos y reseteo', Icon: Trash2, adminOnly: true },
    ],
  },
]

const inputCls = 'input-field w-full bg-[#0a0a0a] border border-border rounded-lg px-3 py-2 text-sm text-white placeholder-zinc-600 no-drag'
const labelCls = 'text-xs text-zinc-500 uppercase tracking-wider mb-1 block'

function TagList({ items, onRemove, onAdd, placeholder = 'Agregar...' }) {
  const [val, setVal] = useState('')
  const add = () => {
    const v = val.trim()
    if (!v || items.includes(v)) return
    onAdd(v)
    setVal('')
  }
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-2">
        {items.map(item => (
          <span key={item} className="flex items-center gap-1 bg-white/[0.06] border border-border rounded-full px-3 py-1 text-xs text-zinc-300">
            {item}
            <button onClick={() => onRemove(item)} className="text-zinc-500 hover:text-red-400 ml-1 no-drag"><X size={11} /></button>
          </span>
        ))}
        {items.length === 0 && <span className="text-xs text-zinc-600">Sin elementos personalizados</span>}
      </div>
      <div className="flex gap-2">
        <input
          className={`${inputCls} flex-1`}
          value={val}
          onChange={e => setVal(e.target.value)}
          onKeyDown={e => e.key === 'Enter' && add()}
          placeholder={placeholder}
        />
        <button onClick={add} className="btn-primary px-3 py-2 rounded-lg text-sm no-drag flex items-center gap-1">
          <Plus size={13} />
        </button>
      </div>
    </div>
  )
}

const DEFAULT_SURCHARGES = {
  'Tarjeta Débito': 0,
  'Tarjeta Crédito 1 cuota': 0,
  'Tarjeta Crédito 3 cuotas': 10,
  'Tarjeta Crédito 6 cuotas': 18,
  'Tarjeta Crédito 12 cuotas': 30,
  'Tarjeta Crédito 18 cuotas': 45,
  'Tarjeta Crédito 24 cuotas': 60,
  'Transferencia': 0,
}

function getSyncAge(lastSync) {
  if (!lastSync) return null
  const diffMs = Date.now() - new Date(lastSync).getTime()
  const diffMin = Math.floor(diffMs / 60000)
  const formatted = new Date(lastSync).toLocaleString('es-AR', { timeZone: 'America/Argentina/Buenos_Aires', hour12: false })
  const label = diffMin < 1
    ? 'Hace menos de 1 min'
    : diffMin < 60
    ? `Hace ${diffMin} min`
    : `Hace ${Math.floor(diffMin / 60)}h ${diffMin % 60}min`
  if (diffMin < 15) return { color: 'text-green-400', dot: 'bg-green-400', label, formatted }
  if (diffMin < 60) return { color: 'text-amber-400', dot: 'bg-amber-400', label, formatted }
  return { color: 'text-red-400', dot: 'bg-red-400', label, formatted }
}

// ── Backup cifrado ─────────────────────────────────────────────────────────────

// Medio de pago por defecto en Ventas (v3.4.1). "Ninguno" = la vendedora elige en cada venta.
function PaymentDefaultSetting() {
  const [val, setVal] = useState('')
  useEffect(() => { api.settings.get('payment_method_default').then(v => setVal(v === 'Efectivo' ? 'Efectivo' : '')).catch(() => {}) }, [])
  const change = async (v) => { setVal(v); try { await api.settings.set('payment_method_default', v); toast.success('Guardado') } catch {} }
  return (
    <div className="border-t border-border pt-6">
      <h3 className="text-sm font-medium text-white mb-1">Medio de pago por defecto</h3>
      <p className="text-xs text-zinc-500 mb-3">Cómo arranca el medio de pago al abrir una venta nueva. Con "Ninguno", la vendedora debe elegirlo en cada venta.</p>
      <select value={val} onChange={e => change(e.target.value)} className="w-full max-w-xs bg-black/30 border border-border rounded-lg px-3 py-2 text-sm text-zinc-200">
        <option value="">Ninguno (elegir siempre)</option>
        <option value="Efectivo">Efectivo</option>
      </select>
    </div>
  )
}

// Stock en Google Drive (v3.4.0): exporta el stock a una carpeta DELPA-Stock y permite
// compartirla en modo solo lectura. Usa la misma sesión de Google del backup.
function DriveStockSection() {
  const [info, setInfo] = useState(null)
  const [busy, setBusy] = useState(false)
  const [enabled, setEnabled] = useState(false)
  const [includeCosts, setIncludeCosts] = useState(false)
  const [shareMode, setShareMode] = useState('anyone')
  const [emails, setEmails] = useState('')

  const load = async () => {
    try {
      const i = await api.drivestock.info()
      setInfo(i); setEnabled(!!i.enabled); setIncludeCosts(!!i.includeCosts)
    } catch {}
  }
  useEffect(() => { load() }, [])

  const toggleEnabled = async () => { const v = !enabled; setEnabled(v); await api.settings.set('drive_stock_export_enabled', v ? '1' : '0').catch(() => {}); load() }
  const toggleCosts = async () => { const v = !includeCosts; setIncludeCosts(v); await api.settings.set('drive_stock_include_costs', v ? '1' : '0').catch(() => {}); load() }

  const exportNow = async () => {
    setBusy(true)
    try {
      const r = await api.drivestock.exportNow()
      if (r && r.ok) toast.success('Stock exportado a Google Drive')
      else if (r && r.reason === 'not_connected') toast.error('Conectá Google Drive primero (arriba)')
      else toast.error('No se pudo exportar: ' + ((r && (r.error || r.reason)) || 'error'))
    } catch { toast.error('No se pudo exportar') }
    setBusy(false); load()
  }
  const doShare = async () => {
    setBusy(true)
    try {
      const payload = shareMode === 'anyone'
        ? { mode: 'anyone' }
        : { mode: 'users', emails: emails.split(/[,;\s]+/).map(s => s.trim()).filter(Boolean).slice(0, 5) }
      const r = await api.drivestock.share(payload)
      if (r && r.ok) toast.success('Carpeta compartida (solo lectura)')
      else if (r && r.reason === 'not_connected') toast.error('Conectá Google Drive primero')
      else if (r && r.reason === 'no_emails') toast.error('Ingresá al menos un email')
      else toast.error('No se pudo compartir: ' + ((r && (r.error || r.reason)) || ''))
    } catch { toast.error('No se pudo compartir') }
    setBusy(false); load()
  }
  const doUnshare = async () => { setBusy(true); try { const r = await api.drivestock.unshare(); if (r && r.ok) toast.success('Se dejó de compartir') } catch {} setBusy(false); load() }
  const copyLink = () => { if (info && info.link) navigator.clipboard.writeText(info.link).then(() => toast.success('Link copiado'), () => {}) }

  const connected = !!(info && info.connected)
  return (
    <div className="border-t border-border pt-6">
      <h3 className="text-sm font-medium text-white mb-1 flex items-center gap-2">
        <Boxes size={15} className={enabled ? 'text-accent' : 'text-zinc-500'} />
        Stock en Drive
      </h3>
      <p className="text-xs text-zinc-500 mb-3">Exporta el stock a una carpeta <code className="bg-black/30 px-1 rounded">DELPA-Stock</code> (separada del backup): un <b>Stock-ACTUAL.xlsx</b> siempre al día y una copia diaria. Se actualiza al cerrar caja y tras cambios de stock.</p>

      {!connected && (
        <div className="mb-3 p-3 bg-amber-500/10 border border-amber-500/20 rounded-xl text-xs text-amber-400">
          Google Drive no está conectado. La exportación de stock queda inactiva hasta que conectes tu cuenta arriba.
        </div>
      )}

      {/* Activar */}
      <label className="flex items-center justify-between py-2 cursor-pointer">
        <span className="text-sm text-zinc-300">Exportar stock a Drive automáticamente</span>
        <button type="button" onClick={toggleEnabled} className={cn('relative w-10 h-6 rounded-full transition-colors', enabled ? 'bg-accent' : 'bg-zinc-700')}>
          <span className={cn('absolute top-1 w-4 h-4 rounded-full bg-white transition-all', enabled ? 'left-5' : 'left-1')} />
        </button>
      </label>

      {/* Incluir costos */}
      <label className="flex items-center justify-between py-2 cursor-pointer">
        <span className="text-sm text-zinc-300">Incluir costo y precio mayorista</span>
        <button type="button" onClick={toggleCosts} className={cn('relative w-10 h-6 rounded-full transition-colors', includeCosts ? 'bg-accent' : 'bg-zinc-700')}>
          <span className={cn('absolute top-1 w-4 h-4 rounded-full bg-white transition-all', includeCosts ? 'left-5' : 'left-1')} />
        </button>
      </label>
      {includeCosts && (
        <p className="text-xs text-amber-400/90 mb-2">⚠️ El archivo incluirá el <b>costo</b> y el <b>precio mayorista</b>. Quien tenga acceso a la carpeta los verá.</p>
      )}

      <div className="flex items-center gap-2 mt-2">
        <button onClick={exportNow} disabled={busy || !connected} className="btn-primary no-drag flex items-center gap-2 px-4 py-2 rounded-lg text-sm disabled:opacity-50">
          <RefreshCw size={13} className={busy ? 'animate-spin' : ''} /> Exportar ahora
        </button>
        <span className="text-xs text-zinc-600 ml-auto">
          {info && info.lastExport ? `Última exportación: ${new Date(info.lastExport).toLocaleString('es-AR')}` : 'Sin exportaciones aún'}
        </span>
      </div>

      {/* Compartir */}
      <div className="mt-5 border-t border-border/60 pt-4">
        <h4 className="text-xs font-medium text-zinc-300 mb-2">Compartir carpeta (solo lectura)</h4>
        {info && info.shared ? (
          <div className="space-y-2">
            <div className="flex items-center gap-2 text-xs text-zinc-400">
              <Globe size={13} className="text-accent" />
              {info.mode === 'anyone' ? 'Cualquiera con el link puede ver' : `Compartido con: ${(info.emails || []).join(', ')}`}
            </div>
            {info.link && (
              <div className="flex items-center gap-2">
                <input readOnly value={info.link} className="flex-1 bg-black/30 border border-border rounded-lg px-2 py-1.5 text-xs text-zinc-400" />
                <button onClick={copyLink} className="no-drag flex items-center gap-1 px-2 py-1.5 text-xs border border-border rounded-lg text-zinc-300 hover:text-white"><Copy size={12} /> Copiar link</button>
              </div>
            )}
            <button onClick={doUnshare} disabled={busy} className="no-drag flex items-center gap-1 px-3 py-1.5 text-xs border border-border rounded-lg text-zinc-500 hover:text-red-400 hover:border-red-500/30 disabled:opacity-50"><Unlink size={12} /> Dejar de compartir</button>
          </div>
        ) : (
          <div className="space-y-2">
            <div className="flex gap-2 text-xs">
              <button onClick={() => setShareMode('anyone')} className={cn('px-3 py-1.5 rounded-lg border', shareMode === 'anyone' ? 'border-accent text-accent' : 'border-border text-zinc-400')}>Cualquiera con el link</button>
              <button onClick={() => setShareMode('users')} className={cn('px-3 py-1.5 rounded-lg border', shareMode === 'users' ? 'border-accent text-accent' : 'border-border text-zinc-400')}>Emails específicos</button>
            </div>
            {shareMode === 'users' && (
              <input value={emails} onChange={e => setEmails(e.target.value)} placeholder="Hasta 5 emails separados por coma" className="w-full bg-black/30 border border-border rounded-lg px-2 py-1.5 text-xs text-zinc-300" />
            )}
            <p className="text-xs text-amber-400/90">Quien tenga el link verá el stock. Se comparte <b>solo lectura</b>, nunca con permiso de edición.</p>
            <button onClick={doShare} disabled={busy || !connected} className="btn-primary no-drag flex items-center gap-2 px-4 py-2 rounded-lg text-sm disabled:opacity-50"><Globe size={13} /> Compartir</button>
          </div>
        )}
      </div>
    </div>
  )
}

function BackupSection() {
  const [password,   setPassword]   = useState('')
  const [restorePwd, setRestorePwd] = useState('')
  const [showPwd,    setShowPwd]    = useState(false)
  const [creating,   setCreating]   = useState(false)
  const [restoring,  setRestoring]  = useState(false)
  const fi = 'input-field bg-[#0a0a0a] border border-border rounded-lg px-3 py-2 text-sm text-white no-drag'

  const createBackup = async () => {
    if (password.length < 6) return toast.error('La contraseña debe tener al menos 6 caracteres')
    setCreating(true)
    try {
      const res = await api.backup.create(password)
      if (res?.ok) {
        setPassword('')
        toast.success(`Backup creado: ${res.filePath?.split('\\').pop() || 'backup.delpa'}`)
      } else if (!res) {
        // cancelled
      }
    } catch (e) {
      toast.error(e.message || 'Error al crear backup')
    } finally { setCreating(false) }
  }

  const restoreBackup = async () => {
    if (!restorePwd) return toast.error('Ingresá la contraseña del backup')
    if (!confirm('⚠ ATENCIÓN: Esta acción reemplazará TODOS los datos actuales con los del backup. La app se reiniciará automáticamente. ¿Confirmás?')) return
    setRestoring(true)
    try {
      const res = await api.backup.restore(restorePwd)
      if (res?.ok) {
        toast.success('Backup restaurado. Reiniciando...')
        setRestorePwd('')
      }
    } catch (e) {
      toast.error(e.message || 'Error al restaurar backup')
    } finally { setRestoring(false) }
  }

  return (
    <div className="space-y-4">
      <div>
        <h3 className="text-sm font-semibold text-white flex items-center gap-2 mb-1">
          <Lock size={14} className="text-accent" /> Backup de seguridad cifrado
        </h3>
        <p className="text-xs text-zinc-500">Guardá un backup cifrado en tu equipo. No requiere internet. Usá una contraseña segura que puedas recordar.</p>
      </div>

      {/* Crear */}
      <div className="p-4 bg-surface border border-border rounded-xl space-y-3">
        <h4 className="text-xs font-semibold text-zinc-300 flex items-center gap-1.5">
          <Lock size={11} /> Crear backup cifrado
        </h4>
        <p className="text-[11px] text-zinc-600">El archivo se guarda en el escritorio como <code className="text-accent">DELPA-backup-FECHA.delpa</code></p>
        <div className="flex gap-2">
          <div className="relative flex-1">
            <input
              type={showPwd ? 'text' : 'password'}
              placeholder="Contraseña (mín. 6 caracteres)"
              className={`${fi} pr-9 w-full`}
              value={password}
              onChange={e => setPassword(e.target.value)}
              onKeyDown={e => e.key === 'Enter' && createBackup()}
            />
            <button type="button" onClick={() => setShowPwd(v => !v)}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-zinc-500 hover:text-zinc-300 no-drag">
              {showPwd ? <EyeOff size={14}/> : <Eye size={14}/>}
            </button>
          </div>
          <button onClick={createBackup} disabled={creating || password.length < 6}
            className="no-drag btn-primary flex items-center gap-2 px-4 py-2 text-sm rounded-lg disabled:opacity-50 shrink-0">
            <FolderOpen size={13}/>{creating ? 'Creando...' : 'Crear backup'}
          </button>
        </div>
      </div>

      {/* Restaurar */}
      <div className="p-4 bg-surface border border-red-500/20 rounded-xl space-y-3">
        <h4 className="text-xs font-semibold text-red-400 flex items-center gap-1.5">
          <AlertCircle size={11} /> Restaurar backup cifrado
        </h4>
        <p className="text-[11px] text-zinc-600">⚠ Esto reemplaza TODOS los datos actuales. La app se reiniciará automáticamente.</p>
        <div className="flex gap-2">
          <input
            type="password"
            placeholder="Contraseña del backup"
            className={`${fi} flex-1`}
            value={restorePwd}
            onChange={e => setRestorePwd(e.target.value)}
          />
          <button onClick={restoreBackup} disabled={restoring || !restorePwd}
            className="no-drag flex items-center gap-2 px-4 py-2 text-sm border border-red-500/30 text-red-400 hover:bg-red-500/10 rounded-lg transition-colors disabled:opacity-50 shrink-0">
            <Upload size={13}/>{restoring ? 'Restaurando...' : 'Restaurar'}
          </button>
        </div>
      </div>
    </div>
  )
}

export default function Settings() {
  const [tab, setTab] = useState('business')
  const [form, setForm] = useState({ business_name: '', business_address: '', business_phone: '', business_cuit: '', business_logo: '', business_instagram: '', business_facebook: '', business_whatsapp: '', business_website: '', business_hours: '', birthday_message: '', current_sucursal_id: '' })
  const [sizes, setSizes] = useState([])
  const [categories, setCategories] = useState([])
  const [categorySizeGroups, setCategorySizeGroups] = useState({})
  const [paymentMethods, setPaymentMethods] = useState([])
  const [sellers, setSellers] = useState([])
  const [surcharges, setSurcharges] = useState(DEFAULT_SURCHARGES)
  const [priceDisplayMode, setPriceDisplayMode] = useState('0')
  const [emailForm, setEmailForm] = useState({ email_to: '',
    report_weekly_enabled: '1', report_monthly_enabled: '1', report_email_to: '', report_email_cc: '',
    report_weekly_dow: '1', report_weekly_hour: '19', report_monthly_day: '1', report_monthly_hour: '19',
    stock_report_on_close: '0' })
  const [emailTesting, setEmailTesting] = useState(false)
  const [gdStatus, setGdStatus] = useState({ connected: false, email: null, lastBackupAt: null, notConfigured: false })
  const [gdLoading, setGdLoading] = useState(false)
  const [sucursales, setSucursales] = useState([])
  const [afipForm, setAfipForm] = useState({ afip_env: 'testing', afip_punto_venta: '1', afip_cond_fiscal: 'RI', mono_categoria: 'C', iva_alicuota: '21' })
  const [afipStatus, setAfipStatus] = useState(null)
  const [afipTesting, setAfipTesting] = useState(false)
  const [afipSaving, setAfipSaving] = useState(false)
  const [certStatus, setCertStatus] = useState(null)
  const [certBusy, setCertBusy] = useState(false)
  const [saving, setSaving] = useState(false)

  // Red de locales (multi-nodo por CUIT)
  const [netCfg, setNetCfg] = useState({ branch_type: '', branch_name: '', branch_share_stock: '1', network_code: '' })
  const [netInfo, setNetInfo] = useState(null)   // { hardwareId, cuit, lastSyncAt }
  const [netSaving, setNetSaving] = useState(false)
  const [netSyncing, setNetSyncing] = useState(false)

  // Logs técnicos
  const [techLogs, setTechLogs] = useState([])
  const [techModules, setTechModules] = useState([])
  const [techLevel, setTechLevel] = useState('')
  const [techModule, setTechModule] = useState('')
  const [techLoading, setTechLoading] = useState(false)
  const [techExpanded, setTechExpanded] = useState(null)
  const [techUnseen, setTechUnseen] = useState(0)
  const [techClearConfirm, setTechClearConfirm] = useState(false)

  // Mercado Pago
  const [mpToken, setMpToken] = useState('')
  const [mpSandbox, setMpSandbox] = useState(false)
  const [mpStatus, setMpStatus] = useState(null)
  const [mpTesting, setMpTesting] = useState(false)
  const [mpSaving, setMpSaving] = useState(false)
  const [mpPosName, setMpPosName] = useState('')
  const [mpPosData, setMpPosData] = useState(null)
  const [mpCreatingPos, setMpCreatingPos] = useState(false)
  const [mpQrImageUrl, setMpQrImageUrl] = useState(null)
  const [mpQrPdfUrl, setMpQrPdfUrl] = useState(null)
  const [mpPosExternalId, setMpPosExternalId] = useState('')
  const [mpSavingExternalId, setMpSavingExternalId] = useState(false)
  const [mpLinking, setMpLinking] = useState(false)
  const [mpManualStoreId, setMpManualStoreId] = useState('')

  // Tienda Nube
  const [tnStatus, setTnStatus] = useState({ connected: false })
  const [tnLoading, setTnLoading] = useState(false)
  const [tnSyncResult, setTnSyncResult] = useState(null)
  const [tnCustomerSync, setTnCustomerSync] = useState(null) // { total, created, updated, done }
  const [tnCustomerSyncing, setTnCustomerSyncing] = useState(false)
  const logoRef = useRef()

  // Usuarios
  const [users, setUsers] = useState([])
  const [userForm, setUserForm] = useState({ username: '', password: '', role: 'vendedor', seller_name: '' })
  const [userShowPw, setUserShowPw] = useState(false)
  const [userEditing, setUserEditing] = useState(null)
  const [userNewPw, setUserNewPw] = useState('')
  const [userSaving, setUserSaving] = useState(false)
  const [sellerNewName, setSellerNewName] = useState('')
  const [sellerNewRate, setSellerNewRate] = useState(0)

  // Fidelización
  const [pointsForm, setPointsForm] = useState({ points_enabled: '0', points_per_pesos: '1000', point_value: '100', points_min_redeem: '5', points_expiry_days: '180', change_ticket_days: '30' })
  const { user: sessionUser, logout: sessionLogout } = useAuth()
  const [guide, setGuide] = useState(null)   // guía paso a paso abierta (EMAIL_GUIDE | AFIP_GUIDE)
  const [sessionForm, setSessionForm] = useState({ keep_session_active: '1', session_timeout_minutes: '480' })
  const [sessionSaving, setSessionSaving] = useState(false)
  const [pointsSaving, setPointsSaving] = useState(false)

  // Fixed costs
  const [fixedCosts, setFixedCosts] = useState([])
  const [fcForm, setFcForm] = useState({ name: '', amount: '', category: 'General' })
  const [fcSaving, setFcSaving] = useState(false)
  const [weeklySending, setWeeklySending] = useState(false)

  // Barcode scanner
  const [barcodeScanner, setBarcodeScanner] = useState(false)
  const [fondoCaja, setFondoCaja] = useState(false)



  // Licencia
  const [licenseInfo, setLicenseInfo] = useState(null)
  const [licenseCode, setLicenseCode] = useState('')
  const [licenseActivating, setLicenseActivating] = useState(false)
  const [licenseCopied, setLicenseCopied] = useState(false)

  // Módulos activables/desactivables
  const [moduleFlags, setModuleFlags] = useState(() => {
    const mf = {}; for (const m of MODULES) mf[m.key] = m.default === '1'; return mf
  })
  const [moduleSaving, setModuleSaving] = useState('')

  const load = useCallback(async () => {
    try {
      const all = await api.settings.getAll()
      setForm({
        business_name:        all.business_name        || '',
        business_address:     all.business_address     || '',
        business_phone:       all.business_phone       || '',
        business_cuit:        all.business_cuit        || '',
        business_logo:        all.business_logo        || '',
        business_instagram:   all.business_instagram   || '',
        business_facebook:    all.business_facebook    || '',
        business_whatsapp:    all.business_whatsapp    || '',
        business_website:     all.business_website     || '',
        business_hours:       all.business_hours       || '',
        birthday_message:     all.birthday_message     || 'Feliz cumple [nombre]! 🎁 Pasate por el local, te tenemos un regalo especial 🎉',
        current_sucursal_id:  all.current_sucursal_id  || '',
      })
      api.sucursales.list().then(setSucursales).catch(() => {})
      setSizes(JSON.parse(all.custom_sizes || '[]'))
      setCategories(JSON.parse(all.custom_categories || '[]'))
      try { setCategorySizeGroups(JSON.parse(all.category_size_groups || '{}')) } catch {}
      setPaymentMethods(JSON.parse(all.custom_payment_methods || '[]'))
      try { setSurcharges({ ...DEFAULT_SURCHARGES, ...JSON.parse(all.surcharges_json || '{}') }) } catch {}
      setPriceDisplayMode(all.price_display_mode || '0')
      const mf = {}; for (const m of MODULES) mf[m.key] = isModuleEnabled(all, m.key)
      setModuleFlags(mf)
      api.sellers.list().then(setSellers).catch(() => {})
      setPointsForm({
        points_enabled:   all.points_enabled   || '0',
        points_per_pesos: all.points_per_pesos || '1000',
        point_value:      all.point_value      || '100',
        points_min_redeem: all.points_min_redeem || '5',
        points_expiry_days: all.points_expiry_days || '180',
        change_ticket_days: all.change_ticket_days || '30',
      })
      setSessionForm({
        keep_session_active: all.keep_session_active ?? '1',
        session_timeout_minutes: all.session_timeout_minutes || '480',
      })
      setNetCfg({
        branch_type:        all.branch_type        || '',
        branch_name:        all.branch_name         || '',
        branch_share_stock: all.branch_share_stock ?? '1',
        network_code:       all.network_code        || '',
      })
      api.network.status().then(setNetInfo).catch(() => {})
      setEmailForm({
        email_to:   all.email_to   || '',
        report_weekly_enabled:  all.report_weekly_enabled  ?? '1',
        report_monthly_enabled: all.report_monthly_enabled ?? '1',
        report_email_to:  all.report_email_to  || '',
        report_email_cc:  all.report_email_cc  || '',
        report_weekly_dow:  all.report_weekly_dow  || '1',
        report_weekly_hour: all.report_weekly_hour || '19',
        report_monthly_day:  all.report_monthly_day  || '1',
        report_monthly_hour: all.report_monthly_hour || '19',
        stock_report_on_close: all.stock_report_on_close ?? '0',
      })
      setAfipForm({
        afip_env:           all.afip_env           || 'testing',
        afip_punto_venta:   all.afip_punto_venta   || '1',
        afip_cond_fiscal:   all.afip_cond_fiscal   || 'RI',
        mono_categoria:     all.mono_categoria     || 'C',
        iva_alicuota:       all.iva_alicuota       || '21',
      })
      setBarcodeScanner(all.barcode_scanner === '1')
      setFondoCaja(all.fondo_caja_enabled === '1')
    } catch {}
  }, [])

  const loadGd = useCallback(async () => {
    try { setGdStatus(await api.googledrive.status()) } catch {}
  }, [])

  const loadMp = useCallback(async () => {
    try {
      const cfg = await api.mp.getConfig()
      setMpToken(cfg.token || '')
      setMpSandbox(cfg.sandbox || false)
      setMpPosExternalId(cfg.external_id || 'petalogestion')
      if (cfg.external_id || cfg.pos_id) {
        setMpPosData(cfg)
        setMpPosName(cfg.pos_name || '')
        if (cfg.qr_image) setMpQrImageUrl(cfg.qr_image)
        if (cfg.qr_pdf)   setMpQrPdfUrl(cfg.qr_pdf)
      }
    } catch {}
  }, [])

  const loadTn = useCallback(async () => {
    try { setTnStatus(await api.tn.status()) } catch {}
  }, [])

  const loadAfipStatus = useCallback(async () => {
    try { setAfipStatus(await api.afip.status()) } catch {}
    try { setCertStatus(await api.afip.certStatus()) } catch {}
  }, [])

  const genCSR = async () => {
    setCertBusy(true)
    try {
      const res = await api.afip.generateCSR()
      if (res?.ok) {
        toast.success(res.csrSaved ? 'CSR generado y guardado. Subilo a AFIP y después cargá el .crt acá.' : (res.message || 'Clave privada generada.'))
        setCertStatus(await api.afip.certStatus())
      } else toast.error(res?.error || 'No se pudo generar el CSR')
    } catch (e) { toast.error(e?.message || 'Error') }
    finally { setCertBusy(false) }
  }

  const loadCrt = async () => {
    setCertBusy(true)
    try {
      const res = await api.afip.loadCert()
      if (res?.ok) {
        toast.success(`Certificado cargado${res.cuit ? ` · CUIT ${res.cuit}` : ''}${res.venceDisplay ? ` · vence ${res.venceDisplay}` : ''}`)
        setCertStatus(res)
        loadAfipStatus()
      } else if (!res?.canceled) toast.error(res?.error || 'No se pudo cargar el certificado')
    } catch (e) { toast.error(e?.message || 'Error') }
    finally { setCertBusy(false) }
  }

  const loadUsers = useCallback(async () => {
    try { setUsers(await api.auth.users.list()) } catch {}
  }, [])

  const loadLicense = useCallback(async () => {
    try { setLicenseInfo(await api.license.status()) } catch {}
  }, [])

  const loadFixedCosts = useCallback(async () => {
    try { setFixedCosts(await api.fixedcosts.list()) } catch {}
  }, [])

  const saveAfip = async () => {
    setAfipSaving(true)
    try {
      await Promise.all(Object.entries(afipForm).map(([k, v]) => api.settings.set(k, v)))
      toast.success('Configuración AFIP guardada')
      loadAfipStatus()
    } catch { toast.error('Error al guardar') }
    finally { setAfipSaving(false) }
  }

  const testAfipConexion = async () => {
    setAfipTesting(true)
    try {
      const res = await api.afip.testConexion()
      if (res.ok) {
        toast.success(`Conexión AFIP OK · Ambiente: ${res.env} · AppServer: ${res.appServer}`)
        setAfipStatus(s => ({ ...s, connected: true }))
      } else {
        toast.error(`Error AFIP: ${res.error}`)
        setAfipStatus(s => ({ ...s, connected: false }))
      }
    } catch (e) { toast.error(e.message) }
    finally { setAfipTesting(false) }
  }

  const [, setTick] = useState(0)

  useEffect(() => {
    load()
    loadGd()
    loadAfipStatus()
    loadTn()
    loadMp()
    loadUsers()
    loadLicense()
    loadFixedCosts()
    const unsubGd = window.electron.on('sync:status', () => { loadGd(); setGdLoading(false) })
    const unsubTn = window.electron.on('tn:status', (s) => setTnStatus(s || { connected: false }))
    const unsubTnCustomer = window.electron.on('tn:customerSyncProgress', (p) => setTnCustomerSync(p))
    // Tick every 60s so sync-age color refreshes without a new event from main
    const ticker = setInterval(() => setTick(t => t + 1), 60 * 1000)
    return () => { unsubGd(); unsubTn(); unsubTnCustomer(); clearInterval(ticker) }
  }, [load, loadGd, loadTn, loadMp, loadUsers, loadLicense, loadFixedCosts])

  const saveBusiness = async () => {
    setSaving(true)
    try {
      await Promise.all(Object.entries(form).map(([k, v]) => api.settings.set(k, v)))
      toast.success('Datos del negocio guardados')
    } catch { toast.error('Error al guardar') }
    finally { setSaving(false) }
  }

  const saveArray = async (key, arr) => {
    try { await api.settings.set(key, JSON.stringify(arr)); toast.success('Guardado') }
    catch { toast.error('Error al guardar') }
  }

  const saveSurcharges = async (obj) => {
    try { await api.settings.set('surcharges_json', JSON.stringify(obj)); toast.success('Recargos guardados') }
    catch { toast.error('Error al guardar') }
  }

  const togglePriceDisplayMode = async () => {
    const next = priceDisplayMode === '1' ? '0' : '1'
    setPriceDisplayMode(next)
    try { await api.settings.set('price_display_mode', next); toast.success(next === '1' ? 'Modo precio lista / efectivo activado' : 'Modo recargo restaurado') }
    catch { setPriceDisplayMode(priceDisplayMode); toast.error('Error al guardar') }
  }

  const savePoints = async () => {
    setPointsSaving(true)
    try {
      await Promise.all(Object.entries(pointsForm).map(([k, v]) => api.settings.set(k, v)))
      toast.success('Configuración de fidelización guardada')
    } catch { toast.error('Error al guardar') }
    finally { setPointsSaving(false) }
  }

  const saveSession = async () => {
    setSessionSaving(true)
    try {
      await Promise.all(Object.entries(sessionForm).map(([k, v]) => api.settings.set(k, v)))
      toast.success('Configuración de sesión guardada')
    } catch { toast.error('Error al guardar') }
    finally { setSessionSaving(false) }
  }

  const saveNet = async () => {
    setNetSaving(true)
    try {
      await Promise.all(Object.entries(netCfg).map(([k, v]) => api.settings.set(k, v)))
      toast.success('Configuración de red guardada')
      api.network.status().then(setNetInfo).catch(() => {})
    } catch { toast.error('Error al guardar') }
    finally { setNetSaving(false) }
  }

  const netSyncNow = async () => {
    setNetSyncing(true)
    try {
      await api.network.syncNow()
      toast.success('Stock enviado a la red')
      setTimeout(() => api.network.status().then(setNetInfo).catch(() => {}), 2500)
    } catch (e) { toast.error(e.message || 'Error al sincronizar') }
    finally { setNetSyncing(false) }
  }

  const loadTechLogs = useCallback(async () => {
    setTechLoading(true)
    try {
      const [logs, mods] = await Promise.all([
        api.techLogs.getAll({ level: techLevel || undefined, module: techModule || undefined }),
        api.techLogs.modules(),
      ])
      setTechLogs(logs); setTechModules(mods)
    } catch { /* noop */ }
    finally { setTechLoading(false) }
  }, [techLevel, techModule])

  // Badge de errores nuevos (solo admin)
  useEffect(() => {
    if (sessionUser?.role === 'admin') api.techLogs.unseenCount().then(setTechUnseen).catch(() => {})
  }, [sessionUser])

  // Al entrar al tab: cargar y marcar como visto (limpia el badge)
  useEffect(() => {
    if (tab === 'logstecnicos') {
      loadTechLogs()
      api.techLogs.markSeen().then(() => setTechUnseen(0)).catch(() => {})
    }
  }, [tab, loadTechLogs])

  const exportTechLogs = async () => {
    try {
      const txt = await api.techLogs.export()
      const blob = new Blob([txt], { type: 'text/plain;charset=utf-8' })
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = `DELPA-logs-tecnicos-${new Date().toISOString().slice(0, 10)}.txt`
      document.body.appendChild(a); a.click(); a.remove()
      setTimeout(() => URL.revokeObjectURL(url), 1000)
      toast.success('Logs exportados')
    } catch (e) { toast.error('No se pudieron exportar los logs') }
  }

  const clearTechLogs = async () => {
    try { await api.techLogs.clear(); setTechLogs([]); setTechClearConfirm(false); toast.success('Logs limpiados') }
    catch { toast.error('Error al limpiar') }
  }

  const handleLicenseActivate = async () => {
    if (!licenseCode.trim()) return toast.error('Ingresá el código de licencia')
    setLicenseActivating(true)
    try {
      const res = await api.license.activate(licenseCode)
      if (res.ok) {
        toast.success('Licencia activada correctamente')
        setLicenseCode('')
        loadLicense()
        window.dispatchEvent(new CustomEvent('license:updated'))
      } else toast.error(res.error || 'Código inválido')
    } catch (e) { toast.error(e.message || 'Error') }
    finally { setLicenseActivating(false) }
  }

  const addSeller = async () => {
    const name = sellerNewName.trim()
    if (!name || sellers.some(s => s.name === name)) return
    try {
      await api.sellers.add({ name, commission_rate: Number(sellerNewRate) || 0 })
      const updated = await api.sellers.list()
      setSellers(updated)
      setSellerNewName('')
      setSellerNewRate(0)
      toast.success('Vendedora agregada')
    } catch (e) { toast.error(e.message || 'Error al agregar') }
  }

  const saveEmail = async () => {
    setSaving(true)
    try {
      await Promise.all(Object.entries(emailForm).map(([k, v]) => api.settings.set(k, v)))
      toast.success('Configuración de email guardada')
    } catch { toast.error('Error al guardar') }
    finally { setSaving(false) }
  }

  const testEmail = async () => {
    if (!emailForm.email_to) return toast.error('Completá el email destinatario primero')
    setEmailTesting(true)
    try {
      await saveEmail()
      // El email sale por el servidor central (VPS), no por Resend local (el cliente ya no
      // tiene API key local desde v3.3.3). Prueba el envío real a la dirección indicada.
      const res = await api.email.testCentral(emailForm.email_to)
      if (res?.ok) toast.success(`Email de prueba enviado a ${emailForm.email_to}`)
      else toast.error(res?.error || 'No se pudo enviar el email de prueba')
    } catch (e) { toast.error(e.message || 'Error al enviar') }
    finally { setEmailTesting(false) }
  }

  const handleLogo = (e) => {
    const file = e.target.files?.[0]
    if (!file) return
    const reader = new FileReader()
    reader.onload = (ev) => setForm(p => ({ ...p, business_logo: ev.target.result }))
    reader.readAsDataURL(file)
  }

  const handleGdAuth = async () => {
    setGdLoading(true)
    try {
      await api.googledrive.auth()
      await loadGd()
      toast.success('Google Drive conectado')
    } catch (e) {
      toast.error(e.message || 'Error al conectar')
      setGdLoading(false)
    }
  }

  const handleGdBackup = async () => {
    setGdLoading(true)
    try {
      const res = await api.googledrive.backup()
      if (res?.error === 'session_expired') {
        loadGd()
        toast.error('Sesión de Google Drive expirada. Reconectá tu cuenta.')
      } else {
        toast.success('Backup completado')
      }
    } catch (e) {
      toast.error(e.message || 'Error en backup')
      setGdLoading(false)
    }
  }

  const handleGdDisconnect = async () => {
    try {
      await api.googledrive.disconnect()
      setGdStatus({ connected: false, email: null, lastBackupAt: null })
      toast.success('Desconectado de Google Drive')
    } catch { toast.error('Error') }
  }

  const handleTnConnect = async () => {
    setTnLoading(true)
    setTnSyncResult(null)
    try {
      const res = await api.tn.connect()
      if (res.ok) { toast.success('Tienda Nube conectada'); loadTn() }
      else toast.error(res.error || 'Error al conectar')
    } catch (e) { toast.error(e.message || 'Error al conectar') }
    finally { setTnLoading(false) }
  }

  const handleTnDisconnect = async () => {
    try {
      await api.tn.disconnect()
      setTnStatus({ connected: false })
      toast.success('Tienda Nube desconectada')
    } catch { toast.error('Error') }
  }

  const handleTnSync = async () => {
    setTnLoading(true)
    setTnSyncResult(null)
    try {
      const res = await api.tn.syncAll()
      setTnSyncResult(res)
      if (res.ok) toast.success(`Sincronizado: ${res.pushed} productos, ${res.stockSynced} stocks`)
      else toast.error('Error en sincronización')
    } catch (e) { toast.error(e.message || 'Error') }
    finally { setTnLoading(false); loadTn() }
  }

  const handleTnSyncStock = async () => {
    setTnLoading(true)
    try {
      const res = await api.tn.syncStock()
      if (res.ok) toast.success(`Stock sincronizado: ${res.synced} variantes`)
      else toast.error('Error al sincronizar stock')
    } catch (e) { toast.error(e.message || 'Error') }
    finally { setTnLoading(false) }
  }

  const handleTnSyncCustomers = async () => {
    setTnCustomerSyncing(true)
    setTnCustomerSync(null)
    try {
      const res = await api.tn.syncCustomers()
      if (res.ok) {
        setTnCustomerSync({ ...res, done: true })
        toast.success(`Clientes importados: ${res.created} nuevos, ${res.updated} actualizados`)
      } else {
        toast.error(res.error || 'Error al importar clientes')
      }
    } catch (e) { toast.error(e.message || 'Error') }
    finally { setTnCustomerSyncing(false) }
  }

  const f = (k, v) => setForm(p => ({ ...p, [k]: v }))

  // Activa/desactiva un módulo. Guarda al instante en SQLite; el evento
  // settings:changed hace que el menú lateral se actualice sin reiniciar.
  const toggleModule = async (key, val) => {
    setModuleFlags(p => ({ ...p, [key]: val }))   // optimista
    setModuleSaving(key)
    try {
      await api.settings.set(moduleKey(key), val ? '1' : '0')
      toast.success(val ? 'Módulo activado' : 'Módulo desactivado')
    } catch {
      setModuleFlags(p => ({ ...p, [key]: !val }))  // revertir si falla
      toast.error('No se pudo guardar el cambio')
    } finally {
      setModuleSaving('')
    }
  }

  return (
    <motion.div
      initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: -4 }} transition={{ duration: 0.18 }}
      className="p-6"
    >
      <PageHeader title="Configuración" subtitle="Personalizá el sistema a tu negocio" actions={<HelpButton module="config" label="Configuración" />} />

      <div className="flex gap-6 mt-6">
        {/* ── Nav lateral ── */}
        <aside className="w-44 shrink-0 space-y-5">
          {TAB_GROUPS.map(group => (
            <div key={group.label}>
              <p className="text-[10px] font-semibold text-zinc-600 uppercase tracking-wider mb-1.5 px-2">
                {group.label}
              </p>
              <div className="space-y-0.5">
                {group.items
                  .filter(it => !it.adminOnly || sessionUser?.role === 'admin')
                  .filter(it => !it.mod || moduleFlags[it.mod])
                  .map(({ id, label, Icon }) => (
                  <button
                    key={id}
                    onClick={() => setTab(id)}
                    className={cn(
                      'no-drag w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-[13px] transition-colors text-left border-l-2',
                      tab === id
                        ? 'bg-accent/10 border-accent text-accent font-semibold'
                        : 'text-zinc-500 hover:text-zinc-200 hover:bg-white/[0.04] border-transparent'
                    )}
                  >
                    <Icon size={13} strokeWidth={tab === id ? 2.2 : 1.8} />
                    <span className="flex-1">{label}</span>
                    {id === 'logstecnicos' && techUnseen > 0 && (
                      <span className="ml-auto min-w-[18px] h-[18px] px-1 rounded-full bg-red-500 text-white text-[10px] font-bold flex items-center justify-center">
                        {techUnseen > 99 ? '99+' : techUnseen}
                      </span>
                    )}
                  </button>
                ))}
              </div>
            </div>
          ))}
        </aside>

        {/* ── Contenido ── */}
        <div className="flex-1 min-w-0">

      {/* ── Tab: Negocio ── */}
      {tab === 'business' && (
        <div className="max-w-lg space-y-4">
          <div>
            <label className={labelCls}>Nombre del negocio</label>
            <input className={inputCls} value={form.business_name} onChange={e => f('business_name', e.target.value)} placeholder="Ej: Mi Tienda" />
          </div>
          <div>
            <label className={labelCls}>Dirección</label>
            <input className={inputCls} value={form.business_address} onChange={e => f('business_address', e.target.value)} placeholder="Av. Siempre Viva 123" />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className={labelCls}>Teléfono</label>
              <input className={inputCls} value={form.business_phone} onChange={e => f('business_phone', e.target.value)} placeholder="+54 9 11 ..." />
            </div>
            <div>
              <label className={labelCls}>CUIT</label>
              <input className={inputCls} value={form.business_cuit} onChange={e => f('business_cuit', e.target.value)} placeholder="20-12345678-9" />
            </div>
          </div>

          {/* Datos de contacto (aparecen en tickets, facturas, emails y PDFs) */}
          <div className="pt-2 border-t border-border/60">
            <p className="text-xs font-medium text-zinc-400 mb-3">Contacto y redes (se muestran en el pie de tickets, facturas, emails y PDFs)</p>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className={labelCls}>Instagram</label>
                <input className={inputCls} value={form.business_instagram} onChange={e => f('business_instagram', e.target.value)} placeholder="@petalorosa" />
              </div>
              <div>
                <label className={labelCls}>Facebook</label>
                <input className={inputCls} value={form.business_facebook} onChange={e => f('business_facebook', e.target.value)} placeholder="/petalorosa o link" />
              </div>
              <div>
                <label className={labelCls}>WhatsApp de contacto</label>
                <input className={inputCls} value={form.business_whatsapp} onChange={e => f('business_whatsapp', e.target.value)} placeholder="+54 9 223 555-1234" />
              </div>
              <div>
                <label className={labelCls}>Sitio web</label>
                <input className={inputCls} value={form.business_website} onChange={e => f('business_website', e.target.value)} placeholder="www.misitio.com" />
              </div>
            </div>
            <div className="mt-3">
              <label className={labelCls}>Horarios de atención</label>
              <input className={inputCls} value={form.business_hours} onChange={e => f('business_hours', e.target.value)} placeholder="Lun a Vie 9 a 19hs · Sáb 9 a 13hs" />
            </div>
          </div>

          {/* Sucursal actual */}
          {sucursales.length > 0 && (
            <div>
              <label className={labelCls}>Sucursal de este equipo</label>
              <select className={inputCls} value={form.current_sucursal_id} onChange={e => f('current_sucursal_id', e.target.value)}>
                <option value="">Sin asignar</option>
                {sucursales.map(s => <option key={s.id} value={String(s.id)}>{s.name}</option>)}
              </select>
              <p className="text-xs text-zinc-600 mt-1">Identifica las ventas de este equipo con la sucursal seleccionada.</p>
            </div>
          )}

          {/* Logo */}
          <div>
            <label className={labelCls}>Logo del negocio</label>
            <div className="flex items-center gap-3">
              {form.business_logo && (
                <img src={form.business_logo} alt="logo" className="h-12 w-auto object-contain bg-white/5 rounded-lg p-1 border border-border" />
              )}
              <input ref={logoRef} type="file" accept="image/*" onChange={handleLogo} className="hidden" />
              <button
                onClick={() => logoRef.current?.click()}
                className="no-drag flex items-center gap-2 px-4 py-2 text-sm border border-border rounded-lg text-zinc-400 hover:text-white hover:border-accent transition-colors"
              >
                <Upload size={13} /> {form.business_logo ? 'Cambiar logo' : 'Subir logo'}
              </button>
              {form.business_logo && (
                <button onClick={() => f('business_logo', '')} className="no-drag text-xs text-zinc-600 hover:text-red-400">Quitar</button>
              )}
            </div>
          </div>

          {/* Birthday message */}
          <div>
            <label className={labelCls}>Mensaje de cumpleaños (WhatsApp)</label>
            <textarea
              className={`${inputCls} resize-none`}
              rows={3}
              value={form.birthday_message}
              onChange={e => f('birthday_message', e.target.value)}
              placeholder="Feliz cumple [nombre]! 🎁"
            />
            <p className="text-xs text-zinc-600 mt-1">Usá <code className="bg-white/[0.06] px-1 rounded">[nombre]</code> para personalizar con el nombre de la clienta.</p>
          </div>

          {/* Barcode scanner toggle */}
          <div className="flex items-center justify-between p-3 bg-surface border border-border rounded-xl">
            <div>
              <p className="text-sm font-medium text-white">Lector de código de barras en ventas</p>
              <p className="text-xs text-zinc-500 mt-0.5">Detecta automáticamente el escaneo y agrega el producto al carrito</p>
            </div>
            <button
              onClick={async () => {
                const next = !barcodeScanner
                setBarcodeScanner(next)
                await api.settings.set('barcode_scanner', next ? '1' : '0')
                toast.success(next ? 'Lector de barras activado' : 'Lector de barras desactivado')
              }}
              className={cn(
                'no-drag relative w-11 h-6 rounded-full transition-colors shrink-0',
                barcodeScanner ? 'bg-accent' : 'bg-zinc-700'
              )}
            >
              <span className={cn(
                'absolute top-1 w-4 h-4 rounded-full bg-white transition-transform shadow',
                barcodeScanner ? 'translate-x-5' : 'translate-x-1'
              )} />
            </button>
          </div>

          {/* Fondo de caja (cambio inicial) toggle */}
          <div className="flex items-center justify-between p-3 bg-surface border border-border rounded-xl">
            <div>
              <p className="text-sm font-medium text-white">Habilitar fondo de caja (cambio inicial)</p>
              <p className="text-xs text-zinc-500 mt-0.5">Permite declarar el cambio del día anterior al abrir la caja; se descuenta al cerrar para calcular la diferencia real.</p>
            </div>
            <button
              onClick={async () => {
                const next = !fondoCaja
                setFondoCaja(next)
                await api.settings.set('fondo_caja_enabled', next ? '1' : '0')
                toast.success(next ? 'Fondo de caja activado' : 'Fondo de caja desactivado')
              }}
              className={cn(
                'no-drag relative w-11 h-6 rounded-full transition-colors shrink-0',
                fondoCaja ? 'bg-accent' : 'bg-zinc-700'
              )}
            >
              <span className={cn(
                'absolute top-1 w-4 h-4 rounded-full bg-white transition-transform shadow',
                fondoCaja ? 'translate-x-5' : 'translate-x-1'
              )} />
            </button>
          </div>

          <div className="pt-2">
            <button onClick={saveBusiness} disabled={saving} className="btn-primary no-drag px-5 py-2 rounded-lg text-sm">
              {saving ? 'Guardando...' : 'Guardar datos'}
            </button>
          </div>
        </div>
      )}

      {/* ── Tab: Talles ── */}
      {tab === 'sizes' && (
        <div className="max-w-lg">
          <p className="text-sm text-zinc-500 mb-4">Estos talles se agregan a los predeterminados (34–50, XS–XXL, Calzado 25–48) en el módulo de Productos.</p>
          <TagList
            items={sizes}
            placeholder="Ej: 4XL, 56, XXXL..."
            onAdd={v => { const next = [...sizes, v]; setSizes(next); saveArray('custom_sizes', next) }}
            onRemove={v => { const next = sizes.filter(s => s !== v); setSizes(next); saveArray('custom_sizes', next) }}
          />
        </div>
      )}

      {/* ── Tab: Categorías ── */}
      {tab === 'categories' && (
        <div className="max-w-lg space-y-6">
          <div>
            <p className="text-sm text-zinc-500 mb-4">Categorías personalizadas para filtrar productos.</p>
            <TagList
              items={categories}
              placeholder="Ej: Ropa interior, Accesorios..."
              onAdd={v => { const next = [...categories, v]; setCategories(next); saveArray('custom_categories', next) }}
              onRemove={v => { const next = categories.filter(c => c !== v); setCategories(next); saveArray('custom_categories', next) }}
            />
          </div>
          <div className="border-t border-border pt-5">
            <h3 className="text-sm font-medium text-white mb-1">Talles por categoría</h3>
            <p className="text-xs text-zinc-500 mb-4">Al crear un producto, al seleccionar la categoría se pre-cargan los talles correspondientes.</p>
            <div className="space-y-2">
              {['Jeans','Camisas','Remeras','Buzos','Camperas','Pantalones','Shorts','Ropa interior','Accesorios','Calzado','Otros',...categories].filter((c,i,a)=>a.indexOf(c)===i).map(cat => (
                <div key={cat} className="flex items-center gap-3">
                  <span className="flex-1 text-sm text-zinc-300">{cat}</span>
                  <select
                    className="bg-[#0a0a0a] border border-border rounded-lg px-3 py-1.5 text-sm text-white no-drag"
                    value={categorySizeGroups[cat] || ''}
                    onChange={e => {
                      const next = { ...categorySizeGroups, [cat]: e.target.value || undefined }
                      if (!e.target.value) delete next[cat]
                      setCategorySizeGroups(next)
                      api.settings.set('category_size_groups', JSON.stringify(next)).catch(() => {})
                    }}
                  >
                    <option value="">Sin preselección</option>
                    <option value="numeric">Numérico (34–50)</option>
                    <option value="clothing">Talle (XS–XXL)</option>
                    <option value="american">Americano (28–60)</option>
                    <option value="shoe">Calzado (25–48)</option>
                    <option value="mixed">Ambos</option>
                    <option value="none">Ninguno</option>
                  </select>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* ── Tab: Vendedoras ── */}
      {tab === 'sellers' && (
        <div className="max-w-lg space-y-4">
          <p className="text-sm text-zinc-500">Registrá las vendedoras y sus comisiones. El % se usa en Reportes → Comisiones.</p>
          <div className="space-y-2">
            {sellers.map((s) => (
              <div key={s.id} className="flex items-center gap-3 bg-card border border-border rounded-lg px-4 py-2.5">
                <span className="flex-1 text-sm text-white">{s.name}</span>
                <div className="flex items-center gap-2">
                  <input
                    type="number" min="0" max="100" step="0.1"
                    defaultValue={s.commission_rate}
                    onBlur={async e => {
                      const rate = Number(e.target.value)
                      try {
                        await api.sellers.update(s.id, { name: s.name, commission_rate: rate })
                        setSellers(prev => prev.map(x => x.id === s.id ? { ...x, commission_rate: rate } : x))
                        toast.success('Comisión actualizada')
                      } catch { toast.error('Error al guardar') }
                    }}
                    className="w-20 bg-surface border border-border rounded-lg px-2 py-1 text-sm text-white text-center no-drag"
                  />
                  <span className="text-zinc-500 text-sm">%</span>
                </div>
                <button
                  onClick={async () => {
                    try {
                      await api.sellers.delete(s.id)
                      setSellers(prev => prev.filter(x => x.id !== s.id))
                      toast.success('Vendedora eliminada')
                    } catch { toast.error('Error al eliminar') }
                  }}
                  className="no-drag p-1 text-zinc-500 hover:text-red-400 transition-colors"
                >
                  <X size={13} />
                </button>
              </div>
            ))}
            {sellers.length === 0 && <p className="text-xs text-zinc-600">Sin vendedoras registradas</p>}
          </div>

          <div className="flex gap-2 items-end pt-2 border-t border-border">
            <div className="flex-1">
              <label className={labelCls}>Nombre</label>
              <input
                className={inputCls} value={sellerNewName}
                onChange={e => setSellerNewName(e.target.value)}
                onKeyDown={e => e.key === 'Enter' && addSeller()}
                placeholder="Ej: María..."
              />
            </div>
            <div>
              <label className={labelCls}>Comisión %</label>
              <input
                type="number" min="0" max="100" step="0.1"
                className={`${inputCls} w-24`}
                value={sellerNewRate}
                onChange={e => setSellerNewRate(e.target.value)}
              />
            </div>
            <button onClick={addSeller} className="btn-primary no-drag px-3 py-2 rounded-lg text-sm flex items-center gap-1">
              <Plus size={13} />
            </button>
          </div>

        </div>
      )}

      {/* ── Tab: Recargos ── */}
      {tab === 'surcharges' && (
        <div className="max-w-lg space-y-3">
          {/* Toggle: mostrar precios como lista / efectivo */}
          <div className="flex items-center justify-between bg-card border border-border rounded-xl px-4 py-3 mb-4">
            <div className="pr-4">
              <p className="text-sm text-white font-medium">Mostrar precios como lista / efectivo</p>
              <p className="text-xs text-zinc-500 mt-0.5">En vez de "Recargo X%", el cobro y los tickets muestran el precio final según el medio de pago (precio efectivo con el pago en efectivo, precio de lista con tarjeta/transferencia). El cálculo no cambia.</p>
            </div>
            <button
              onClick={togglePriceDisplayMode}
              className={cn('no-drag relative w-10 h-5 rounded-full transition-colors shrink-0',
                priceDisplayMode === '1' ? 'bg-accent' : 'bg-zinc-700')}
            >
              <span className={cn('absolute top-0.5 w-4 h-4 rounded-full bg-white transition-transform shadow',
                priceDisplayMode === '1' ? 'translate-x-5' : 'translate-x-0.5')} />
            </button>
          </div>
          <p className="text-sm text-zinc-500 mb-4">
            {priceDisplayMode === '1'
              ? 'Estos porcentajes definen la diferencia entre el precio de lista y el precio efectivo según el medio de pago y las cuotas. Se aplican automáticamente en cada venta.'
              : 'Configurá el porcentaje de recargo por medio de pago y cantidad de cuotas. Se aplica automáticamente en cada venta.'}
          </p>
          {Object.entries(surcharges).map(([key, rate]) => (
            <div key={key} className="flex items-center gap-3">
              <span className="flex-1 text-sm text-zinc-300">{key}</span>
              <div className="flex items-center gap-2">
                <input
                  type="number" min="0" max="100" step="0.5"
                  value={rate}
                  onChange={e => {
                    const next = { ...surcharges, [key]: Number(e.target.value) }
                    setSurcharges(next)
                  }}
                  className="w-20 bg-[#0a0a0a] border border-border rounded-lg px-3 py-1.5 text-sm text-white text-center no-drag"
                />
                <span className="text-zinc-500 text-sm">%</span>
              </div>
            </div>
          ))}
          <div className="pt-3">
            <button onClick={() => saveSurcharges(surcharges)} className="btn-primary no-drag px-5 py-2 rounded-lg text-sm">Guardar recargos</button>
          </div>
        </div>
      )}

      {/* ── Tab: Email ── */}
      {tab === 'email' && (
        <div className="max-w-lg space-y-5">
          <p className="text-sm text-zinc-500">Al cerrar la caja se enviará automáticamente un resumen por email. También podés enviarlo manualmente desde el módulo de Caja.</p>

          {/* Envío por Resend */}
          <div className="p-4 bg-blue-500/10 border border-blue-500/20 rounded-xl space-y-2">
            <p className="text-xs font-semibold text-blue-300 uppercase tracking-wider">Envío de emails por Resend</p>
            <p className="text-xs text-blue-400 leading-relaxed">
              Los emails se envían automáticamente desde <span className="font-mono bg-blue-500/10 px-1 rounded">alertas@delpagestion.com.ar</span> — no hace falta configurar Gmail, contraseñas ni SMTP. Solo indicá a qué dirección querés recibirlos.
            </p>
          </div>

          {/* Destinatario */}
          <div>
            <label className={labelCls}>Email para las alertas <span className="text-red-400">*</span></label>
            <input type="email" className={inputCls}
              value={emailForm.email_to}
              onChange={e => setEmailForm(f => ({ ...f, email_to: e.target.value }))}
              placeholder="donde-llegan-los-reportes@gmail.com" />
            <p className="text-xs text-zinc-600 mt-1">A esta dirección llegan los resúmenes de caja y las alertas.</p>
          </div>

          {/* ── Informes automáticos ── */}
          <div className="pt-2 border-t border-border space-y-4">
            <div className="flex items-center gap-2">
              <h4 className="text-sm font-semibold text-white">Informes automáticos</h4>
              <span className="text-[10px] bg-accent/15 text-accent px-2 py-0.5 rounded-full">Nuevo</span>
            </div>
            <p className="text-xs text-zinc-600 -mt-2">Resúmenes semanales y mensuales con branding DELPA. Se guardan en la app (módulo Informes) y se envían por email.</p>

            {/* Toggles */}
            <div className="space-y-2.5">
              {[
                ['report_weekly_enabled',  'Informe semanal', 'Todos los ' + ['dom','lun','mar','mié','jue','vie','sáb'][+emailForm.report_weekly_dow] + ` ${emailForm.report_weekly_hour}hs`],
                ['report_monthly_enabled', 'Informe mensual', `Día ${emailForm.report_monthly_day} de cada mes a las ${emailForm.report_monthly_hour}hs`],
                ['stock_report_on_close',  'Enviar stock por email al cerrar caja', 'Adjunta el PDF del stock actual al email de alertas cada vez que se cierra la caja'],
              ].map(([key, label, hint]) => (
                <label key={key} className="flex items-center justify-between bg-surface border border-border rounded-lg px-4 py-2.5 cursor-pointer">
                  <div>
                    <p className="text-sm text-zinc-200">{label}</p>
                    <p className="text-[11px] text-zinc-600">{hint}</p>
                  </div>
                  <input type="checkbox" className="w-4 h-4 accent-pink-500"
                    checked={emailForm[key] === '1'}
                    onChange={e => setEmailForm(f => ({ ...f, [key]: e.target.checked ? '1' : '0' }))} />
                </label>
              ))}
            </div>

            {/* Destinatarios de informes */}
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className={labelCls}>Email dueño (informes)</label>
                <input type="email" className={inputCls}
                  value={emailForm.report_email_to}
                  onChange={e => setEmailForm(f => ({ ...f, report_email_to: e.target.value }))}
                  placeholder="(usa el destinatario de arriba)" />
              </div>
              <div>
                <label className={labelCls}>Email CC (contador)</label>
                <input type="email" className={inputCls}
                  value={emailForm.report_email_cc}
                  onChange={e => setEmailForm(f => ({ ...f, report_email_cc: e.target.value }))}
                  placeholder="opcional" />
              </div>
            </div>

            {/* Programación */}
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className={labelCls}>Día del informe semanal</label>
                <select className={inputCls}
                  value={emailForm.report_weekly_dow}
                  onChange={e => setEmailForm(f => ({ ...f, report_weekly_dow: e.target.value }))}>
                  {['Domingo','Lunes','Martes','Miércoles','Jueves','Viernes','Sábado'].map((d, i) => (
                    <option key={i} value={String(i)}>{d}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className={labelCls}>Hora (semanal)</label>
                <select className={inputCls}
                  value={emailForm.report_weekly_hour}
                  onChange={e => setEmailForm(f => ({ ...f, report_weekly_hour: e.target.value }))}>
                  {Array.from({ length: 24 }, (_, h) => <option key={h} value={String(h)}>{h}:00</option>)}
                </select>
              </div>
              <div>
                <label className={labelCls}>Día del mes (mensual)</label>
                <select className={inputCls}
                  value={emailForm.report_monthly_day}
                  onChange={e => setEmailForm(f => ({ ...f, report_monthly_day: e.target.value }))}>
                  {Array.from({ length: 28 }, (_, d) => <option key={d} value={String(d + 1)}>{d + 1}</option>)}
                </select>
              </div>
              <div>
                <label className={labelCls}>Hora (mensual)</label>
                <select className={inputCls}
                  value={emailForm.report_monthly_hour}
                  onChange={e => setEmailForm(f => ({ ...f, report_monthly_hour: e.target.value }))}>
                  {Array.from({ length: 24 }, (_, h) => <option key={h} value={String(h)}>{h}:00</option>)}
                </select>
              </div>
            </div>
          </div>

          {/* Buttons */}
          <div className="flex gap-3 pt-1">
            <button
              onClick={testEmail}
              disabled={emailTesting || saving}
              className="no-drag flex items-center gap-2 px-4 py-2 text-sm border border-border rounded-lg text-zinc-300 hover:text-white hover:border-accent transition-colors disabled:opacity-50"
            >
              <Mail size={13} className={emailTesting ? 'animate-pulse' : ''} />
              {emailTesting ? 'Enviando prueba...' : 'Probar envío'}
            </button>
            <button onClick={saveEmail} disabled={saving} className="btn-primary no-drag px-5 py-2 rounded-lg text-sm disabled:opacity-50">
              {saving ? 'Guardando...' : 'Guardar'}
            </button>
          </div>
        </div>
      )}

      {/* ── Tab: AFIP ── */}
      {tab === 'afip' && (
        <div className="max-w-lg space-y-6">
          {/* Status banner */}
          <div className={`flex items-center gap-3 p-4 rounded-xl border ${afipStatus?.connected ? 'bg-green-500/10 border-green-500/20' : 'bg-zinc-800/50 border-border'}`}>
            {afipStatus?.connected
              ? <CheckCircle size={18} className="text-green-400 shrink-0" />
              : <AlertCircle size={18} className="text-zinc-500 shrink-0" />
            }
            <div className="flex-1 min-w-0">
              <p className={`text-sm font-medium ${afipStatus?.connected ? 'text-green-300' : 'text-zinc-400'}`}>
                {afipStatus?.connected ? 'Autenticado con AFIP' : 'No autenticado'}
              </p>
              {afipStatus?.connected && afipStatus.expiresAt && (
                <p className="text-xs text-green-500/70 mt-0.5">
                  TA válido hasta: {new Date(afipStatus.expiresAt).toLocaleString('es-AR')}
                </p>
              )}
              {!afipStatus?.connected && (
                <p className="text-xs text-zinc-600 mt-0.5">Usá "Probar conexión" para autenticarte</p>
              )}
            </div>
            <span className={`text-xs px-2 py-0.5 rounded-full border ${afipStatus?.env === 'production' ? 'bg-red-500/10 border-red-500/30 text-red-400' : 'bg-blue-500/10 border-blue-500/30 text-blue-400'}`}>
              {afipStatus?.env === 'production' ? 'Producción' : 'Testing'}
            </span>
          </div>

          {/* Guía paso a paso */}
          <button
            onClick={() => setGuide(AFIP_GUIDE)}
            className="no-drag inline-flex items-center gap-1.5 rounded-lg bg-accent/15 border border-accent/30 px-3 py-1.5 text-xs font-semibold text-accent hover:bg-accent/25 transition-colors"
          >
            🧾 ¿Cómo configuro AFIP? — Guía paso a paso
          </button>

          {/* ── Certificado digital ── */}
          <div className="p-4 bg-surface border border-border rounded-xl space-y-3">
            <div className="flex items-center gap-2">
              <ShieldCheck size={16} className="text-accent" />
              <p className="text-sm font-semibold text-white">Certificado digital</p>
            </div>

            {!certStatus?.installed ? (
              <div className="flex items-start gap-2 text-xs text-zinc-400 bg-zinc-800/40 border border-border rounded-lg p-3">
                <AlertCircle size={14} className="text-amber-400 shrink-0 mt-0.5" />
                <span>Sin certificado instalado. Generá el CSR, subilo a AFIP y después cargá el .crt que te descargás.</span>
              </div>
            ) : (
              <div className={`rounded-lg p-3 border text-xs ${certStatus.estado === 'vencido' ? 'bg-red-500/10 border-red-500/20' : certStatus.estado === 'por_vencer' ? 'bg-amber-500/10 border-amber-500/20' : 'bg-green-500/10 border-green-500/20'}`}>
                <div className="flex items-center gap-2 mb-1">
                  {certStatus.estado === 'valido' ? <CheckCircle size={14} className="text-green-400" /> : <AlertCircle size={14} className={certStatus.estado === 'vencido' ? 'text-red-400' : 'text-amber-400'} />}
                  <span className={`font-semibold ${certStatus.estado === 'vencido' ? 'text-red-300' : certStatus.estado === 'por_vencer' ? 'text-amber-300' : 'text-green-300'}`}>
                    {certStatus.estado === 'vencido' ? 'Certificado vencido' : certStatus.estado === 'por_vencer' ? `Próximo a vencer (${certStatus.diasRestantes} días)` : 'Certificado válido'}
                  </span>
                </div>
                <div className="text-zinc-300 space-y-0.5">
                  {certStatus.cuit && <div>CUIT: <span className="font-mono">{certStatus.cuit}</span></div>}
                  {certStatus.alias && <div>Alias: <span className="text-zinc-400">{certStatus.alias}</span></div>}
                  {certStatus.venceDisplay && <div>Vence: {certStatus.venceDisplay}</div>}
                  {!certStatus.hasKey && <div className="text-amber-400">⚠️ Falta la clave privada — generá un CSR nuevo.</div>}
                  {certStatus.error && <div className="text-red-400">{certStatus.error}</div>}
                </div>
              </div>
            )}

            <div className="flex flex-wrap gap-2">
              <button onClick={genCSR} disabled={certBusy}
                className={`no-drag inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-medium disabled:opacity-50 ${(certStatus?.installed || certStatus?.hasKey) ? 'border border-border text-zinc-200 hover:bg-white/5' : 'bg-accent text-white hover:brightness-110'}`}>
                <Download size={13} /> {certBusy ? 'Procesando…' : (certStatus?.installed ? 'Regenerar / nuevo CSR' : (certStatus?.hasKey ? 'Generar CSR de nuevo' : '1) Generar CSR'))}
              </button>
              {(certStatus?.installed || certStatus?.hasKey) && (
                <button onClick={loadCrt} disabled={certBusy}
                  className="no-drag inline-flex items-center gap-1.5 rounded-lg bg-accent text-white px-3 py-2 text-xs font-medium hover:brightness-110 disabled:opacity-50">
                  <Upload size={13} /> {certStatus?.installed ? 'Reemplazar certificado .crt' : '2) Cargar certificado .crt'}
                </button>
              )}
            </div>
            <p className="text-[11px] text-zinc-600 leading-relaxed">
              {(certStatus?.installed || certStatus?.hasKey)
                ? 'La clave privada y el certificado se guardan en los datos de tu PC (no en la app ni en el build). El CSR usa el CUIT y la razón social de Configuración → Negocio.'
                : 'Primer paso: generá el CSR, subilo a AFIP y después vas a poder cargar el .crt que AFIP te devuelve. El CSR usa el CUIT y la razón social de Configuración → Negocio.'}
            </p>
          </div>

          {/* Ambiente */}
          <div>
            <label className={labelCls}>Ambiente AFIP</label>
            <select
              className={inputCls}
              value={afipForm.afip_env}
              onChange={e => setAfipForm(p => ({ ...p, afip_env: e.target.value }))}
            >
              <option value="testing">Testing (homologación)</option>
              <option value="production">Producción</option>
            </select>
            <p className="text-xs text-zinc-600 mt-1">Usá Testing para pruebas. Cambiá a Producción solo cuando tengas el certificado de producción.</p>
          </div>

          {/* Punto de venta */}
          <div>
            <label className={labelCls}>Punto de venta</label>
            <input
              type="number"
              min="1"
              className={inputCls}
              value={afipForm.afip_punto_venta}
              onChange={e => setAfipForm(p => ({ ...p, afip_punto_venta: e.target.value }))}
              placeholder="1"
            />
            <p className="text-xs text-zinc-600 mt-1">Número de punto de venta habilitado en AFIP (generalmente 1 o 2).</p>
          </div>

          {/* Condición fiscal / Régimen */}
          <div>
            <label className={labelCls}>Régimen fiscal</label>
            <select
              className={inputCls}
              value={afipForm.afip_cond_fiscal}
              onChange={e => setAfipForm(p => ({ ...p, afip_cond_fiscal: e.target.value }))}
            >
              <option value="MONO">Monotributista (emite Factura C)</option>
              <option value="RI">Responsable Inscripto (emite A y B)</option>
            </select>
          </div>

          {/* Monotributo — categoría */}
          {afipForm.afip_cond_fiscal === 'MONO' && (
            <div className="p-4 bg-surface border border-border rounded-xl space-y-3">
              <p className="text-xs font-semibold text-zinc-300">Configuración Monotributo</p>
              <div>
                <label className={labelCls}>Categoría actual</label>
                <select className={inputCls} value={afipForm.mono_categoria}
                  onChange={e => setAfipForm(p => ({ ...p, mono_categoria: e.target.value }))}>
                  {[
                    ['A', '$2.960.000'], ['B', '$4.440.000'], ['C', '$6.210.000'],
                    ['D', '$8.520.000'], ['E', '$10.720.000'], ['F', '$13.420.000'],
                    ['G', '$16.870.000'], ['H', '$21.885.000'], ['I', '$26.260.000'],
                    ['J', '$31.260.000'], ['K', '$36.760.000'],
                  ].map(([cat, lim]) => (
                    <option key={cat} value={cat}>Categoría {cat} — límite anual {lim}</option>
                  ))}
                </select>
                <p className="text-xs text-zinc-600 mt-1">
                  Límite mensual: ${(({'A':2960000,'B':4440000,'C':6210000,'D':8520000,'E':10720000,'F':13420000,'G':16870000,'H':21885000,'I':26260000,'J':31260000,'K':36760000}[afipForm.mono_categoria]??6210000)/12).toLocaleString('es-AR',{maximumFractionDigits:0})}
                </p>
              </div>
            </div>
          )}

          {/* Responsable Inscripto — alícuota IVA */}
          {afipForm.afip_cond_fiscal === 'RI' && (
            <div className="p-4 bg-surface border border-border rounded-xl space-y-3">
              <p className="text-xs font-semibold text-zinc-300">Configuración Responsable Inscripto</p>
              <div>
                <label className={labelCls}>Alícuota de IVA (%)</label>
                <select className={inputCls} value={afipForm.iva_alicuota}
                  onChange={e => setAfipForm(p => ({ ...p, iva_alicuota: e.target.value }))}>
                  <option value="21">21% (alícuota general)</option>
                  <option value="10.5">10.5% (alícuota diferencial)</option>
                  <option value="27">27% (servicios públicos)</option>
                </select>
              </div>
            </div>
          )}

          {/* Buttons */}
          <div className="flex gap-3 pt-1">
            <button
              onClick={testAfipConexion}
              disabled={afipTesting}
              className="no-drag flex items-center gap-2 px-4 py-2 text-sm border border-border rounded-lg text-zinc-300 hover:text-white hover:border-accent transition-colors disabled:opacity-50"
            >
              <ShieldCheck size={13} className={afipTesting ? 'animate-pulse' : ''} />
              {afipTesting ? 'Probando...' : 'Probar conexión'}
            </button>
            <button
              onClick={saveAfip}
              disabled={afipSaving}
              className="btn-primary no-drag px-5 py-2 rounded-lg text-sm disabled:opacity-50"
            >
              {afipSaving ? 'Guardando...' : 'Guardar configuración AFIP'}
            </button>
          </div>
        </div>
      )}

      {/* ── Tab: Tienda Nube ── */}
      {tab === 'tiendanube' && (
        <div className="max-w-lg space-y-6">
          <div className={`flex items-center gap-3 p-4 rounded-xl border ${tnStatus.connected ? 'bg-green-500/10 border-green-500/20' : 'bg-zinc-800/50 border-border'}`}>
            <Store size={18} className={tnStatus.connected ? 'text-green-400' : 'text-zinc-500'} />
            <div className="flex-1">
              <p className={`text-sm font-medium ${tnStatus.connected ? 'text-green-300' : 'text-zinc-400'}`}>
                {tnStatus.connected ? `Conectado a ${tnStatus.domain || 'Tienda Nube'}` : 'No conectado'}
              </p>
              {tnStatus.lastSync ? (() => {
                const sync = getSyncAge(tnStatus.lastSync)
                return sync ? (
                  <div className="flex items-center gap-1.5 mt-1">
                    <span className={`w-2 h-2 rounded-full shrink-0 ${sync.dot}`} />
                    <p className={`text-xs ${sync.color}`}>
                      {sync.label} · {sync.formatted}
                    </p>
                  </div>
                ) : null
              })() : (
                tnStatus.connected && (
                  <p className="text-xs text-zinc-600 mt-0.5">Sin sincronizar aún</p>
                )
              )}
            </div>
          </div>

          {!tnStatus.connected ? (
            <div className="space-y-4">
              <div className="p-4 bg-blue-500/10 border border-blue-500/20 rounded-xl text-xs text-blue-400 space-y-2">
                <p className="font-semibold uppercase tracking-wider">Cómo conectar</p>
                <ol className="list-decimal list-inside space-y-1 leading-relaxed">
                  <li>Hacé click en "Conectar Tienda Nube"</li>
                  <li>Se abrirá el navegador con la pantalla de autorización de Tienda Nube</li>
                  <li>Autorizá la app DELPA Gestión PRO</li>
                  <li>El sistema detecta la autorización automáticamente</li>
                </ol>
              </div>
              <button onClick={handleTnConnect} disabled={tnLoading}
                className="btn-primary no-drag flex items-center gap-2 px-5 py-2.5 rounded-lg text-sm disabled:opacity-50">
                <Store size={15} className={tnLoading ? 'animate-pulse' : ''} />
                {tnLoading ? 'Esperando autorización...' : 'Conectar Tienda Nube'}
              </button>
            </div>
          ) : (
            <div className="space-y-4">
              <div className="grid grid-cols-2 gap-3">
                <button onClick={handleTnSync} disabled={tnLoading}
                  className="btn-primary no-drag flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg text-sm disabled:opacity-50">
                  <ArrowLeftRight size={14} className={tnLoading ? 'animate-spin' : ''} />
                  {tnLoading ? 'Sincronizando...' : 'Sincronizar todo'}
                </button>
                <button onClick={handleTnSyncStock} disabled={tnLoading}
                  className="no-drag flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg text-sm border border-border text-zinc-400 hover:text-white hover:border-zinc-500 transition-colors disabled:opacity-50">
                  <RefreshCw size={14} />
                  Solo stock
                </button>
              </div>

              {/* Customer import */}
              <div className="space-y-2">
                <button onClick={handleTnSyncCustomers} disabled={tnCustomerSyncing || tnLoading}
                  className="no-drag w-full flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg text-sm border border-border text-zinc-400 hover:text-white hover:border-zinc-500 transition-colors disabled:opacity-50">
                  <Users size={14} className={tnCustomerSyncing ? 'animate-pulse' : ''} />
                  {tnCustomerSyncing
                    ? `Importando clientes${tnCustomerSync ? ` (${tnCustomerSync.total})...` : '...'}`
                    : 'Importar todos los clientes'}
                </button>
                {tnCustomerSync?.done && (
                  <p className="text-xs text-green-400 text-center">
                    {tnCustomerSync.created} nuevos · {tnCustomerSync.updated} ya existían · {tnCustomerSync.total} total
                  </p>
                )}
              </div>

              {tnSyncResult && (
                <div className={`p-3 rounded-xl text-xs border ${tnSyncResult.errors?.length > 0 ? 'bg-amber-500/10 border-amber-500/20 text-amber-400' : 'bg-green-500/10 border-green-500/20 text-green-400'}`}>
                  <p className="font-medium mb-1">Resultado</p>
                  <p>{tnSyncResult.pushed} productos · {tnSyncResult.stockSynced} stocks actualizados</p>
                  {tnSyncResult.errors?.length > 0 && (
                    <details className="mt-2">
                      <summary className="cursor-pointer">{tnSyncResult.errors.length} errores</summary>
                      <ul className="mt-1 space-y-0.5 opacity-80">{tnSyncResult.errors.map((e, i) => <li key={i}>{e}</li>)}</ul>
                    </details>
                  )}
                </div>
              )}

              <div className="p-3 bg-white/[0.03] border border-border rounded-xl text-xs text-zinc-500 space-y-1">
                <p className="font-medium text-zinc-400">Info</p>
                <p>ID tienda: <span className="text-zinc-300 font-mono">{tnStatus.storeId}</span></p>
                <p>Dominio: <span className="text-zinc-300">{tnStatus.domain}</span></p>
                <p>Conectado: <span className="text-zinc-300">{tnStatus.connectedAt ? new Date(tnStatus.connectedAt).toLocaleDateString('es-AR') : '—'}</span></p>
              </div>

              <button onClick={handleTnDisconnect}
                className="no-drag flex items-center gap-2 px-4 py-2 text-sm border border-red-500/20 rounded-lg text-red-400 hover:bg-red-500/10 transition-colors">
                <Unlink size={13} /> Desconectar Tienda Nube
              </button>
            </div>
          )}
        </div>
      )}

      {/* ── Tab: Mercado Pago ── */}
      {tab === 'mercadopago' && (
        <div className="max-w-lg space-y-6">

          {/* ── Sección 1: Conexión ── */}
          <div>
            <p className="text-xs font-semibold text-zinc-400 uppercase tracking-wider mb-3">1 · Credenciales</p>

            {mpStatus && (
              <div className={`flex items-center gap-3 p-3 rounded-lg border mb-3 ${mpStatus.ok ? 'bg-green-500/10 border-green-500/20' : 'bg-red-500/10 border-red-500/20'}`}>
                {mpStatus.ok
                  ? <CheckCircle size={15} className="text-green-400 shrink-0" />
                  : <AlertCircle size={15} className="text-red-400 shrink-0" />}
                <div>
                  {mpStatus.ok
                    ? <p className="text-sm text-green-400">Conectado · {mpStatus.name || mpStatus.email}</p>
                    : <p className="text-sm text-red-400">{mpStatus.error}</p>}
                  {mpStatus.ok && mpStatus.email && <p className="text-xs text-zinc-500">{mpStatus.email}</p>}
                </div>
              </div>
            )}

            {/* Sandbox toggle */}
            <div className="flex items-center justify-between p-3 rounded-lg bg-white/[0.03] border border-border mb-3">
              <div>
                <p className="text-sm text-zinc-300 font-medium">{mpSandbox ? 'Modo prueba (Sandbox)' : 'Modo producción'}</p>
                <p className="text-xs text-zinc-600 mt-0.5">{mpSandbox ? 'Usar token TEST-... de sandbox' : 'Usar token APP_USR-... de producción'}</p>
              </div>
              <button
                onClick={async () => {
                  const next = !mpSandbox
                  setMpSandbox(next)
                  setMpPosData(null); setMpQrImageUrl(null); setMpQrPdfUrl(null)
                  await api.mp.saveConfig({ sandbox: next })
                  toast.success(next ? 'Modo prueba activado — usá un token TEST-...' : 'Modo producción activado — usá un token APP_USR-...')
                }}
                className={`no-drag relative w-11 h-6 rounded-full transition-colors ${mpSandbox ? 'bg-amber-500' : 'bg-accent'}`}
              >
                <span className={`absolute top-0.5 left-0.5 w-5 h-5 bg-white rounded-full shadow transition-transform ${mpSandbox ? 'translate-x-5' : 'translate-x-0'}`} />
              </button>
            </div>

            <div className="space-y-2 mb-3">
              <label className={labelCls}>{mpSandbox ? 'Access Token de prueba (TEST-...)' : 'Access Token de producción (APP_USR-...)'}</label>
              <input
                className={inputCls}
                type="password"
                value={mpToken}
                onChange={e => { setMpToken(e.target.value); setMpStatus(null) }}
                placeholder={mpSandbox ? 'TEST-...' : 'APP_USR-...'}
              />
              {/* Token/mode mismatch warning */}
              {mpToken && mpSandbox  && !mpToken.startsWith('TEST-')    && <p className="text-xs text-amber-400">⚠ Modo prueba activado pero el token no empieza con TEST-</p>}
              {mpToken && !mpSandbox && !mpToken.startsWith('APP_USR-') && <p className="text-xs text-amber-400">⚠ Modo producción activado pero el token no empieza con APP_USR-</p>}
              <p className="text-xs text-zinc-600">
                mercadopago.com.ar/developers → Tu app → Credenciales {mpSandbox ? 'de prueba' : 'de producción'} → Access Token
              </p>
            </div>

            <div className="flex gap-2 flex-wrap">
              <button
                onClick={async () => {
                  if (!mpToken.trim()) return toast.error('Ingresá el Access Token primero')
                  setMpSaving(true)
                  try { await api.mp.saveConfig({ token: mpToken.trim(), sandbox: mpSandbox }); toast.success('Token guardado') }
                  catch { toast.error('Error al guardar') }
                  finally { setMpSaving(false) }
                }}
                disabled={mpSaving}
                className="btn-primary no-drag px-4 py-2 rounded-lg text-sm disabled:opacity-40"
              >
                {mpSaving ? 'Guardando...' : 'Guardar token'}
              </button>
              <button
                onClick={async () => {
                  if (!mpToken.trim()) return toast.error('Ingresá el Access Token primero')
                  setMpTesting(true); setMpStatus(null)
                  try {
                    await api.mp.saveConfig({ token: mpToken.trim(), sandbox: mpSandbox })
                    const res = await api.mp.testConnection({ token: mpToken.trim() })
                    setMpStatus(res)
                    if (res.ok) toast.success(`Conexión exitosa · ${res.name || res.email}`)
                    else toast.error(res.error || 'Error de conexión')
                  } catch (e) { toast.error(e.message || 'Error') }
                  finally { setMpTesting(false) }
                }}
                disabled={mpTesting}
                className="no-drag px-4 py-2 rounded-lg text-sm border border-border hover:bg-white/5 text-zinc-300 disabled:opacity-40 transition-colors"
              >
                {mpTesting ? 'Probando...' : 'Probar conexión'}
              </button>
              {mpToken && (
                <button
                  onClick={async () => {
                    setMpToken(''); setMpStatus(null)
                    await api.mp.saveConfig({ token: '' })
                    toast.success('Token eliminado')
                  }}
                  className="no-drag px-3 py-2 rounded-lg text-sm text-zinc-500 hover:text-red-400 transition-colors"
                  title="Desconectar"
                >
                  <Unlink size={14} />
                </button>
              )}
            </div>
          </div>

          <div className="border-t border-border" />

          {/* ── Sección 2: Punto de venta + QR ── */}
          <div>
            <p className="text-xs font-semibold text-zinc-400 uppercase tracking-wider mb-3">2 · Punto de venta (QR fijo)</p>

            {mpPosData?.external_id ? (
              /* ── POS ya configurado ── */
              <div className="space-y-4">
                <div className="flex items-center gap-2 p-3 rounded-lg bg-green-500/10 border border-green-500/20">
                  <CheckCircle size={15} className="text-green-400 shrink-0" />
                  <div>
                    <p className="text-sm text-green-400 font-medium">✓ Punto de venta configurado</p>
                    <p className="text-xs text-zinc-500 font-mono">
                      External ID: {mpPosData.external_id}
                      {mpPosData.pos_id ? ` · POS ID: ${mpPosData.pos_id}` : ''}
                    </p>
                  </div>
                </div>

                {/* Editable External POS ID */}
                <div>
                  <label className={labelCls}>External ID del POS</label>
                  <div className="flex gap-2">
                    <input
                      className={`${inputCls} font-mono`}
                      value={mpPosExternalId}
                      onChange={e => setMpPosExternalId(e.target.value)}
                      placeholder="petalogestion"
                    />
                    <button
                      disabled={mpSavingExternalId || !mpPosExternalId.trim()}
                      onClick={async () => {
                        setMpSavingExternalId(true)
                        try {
                          // Verifica el token y persiste user_id, pos_id y el QR del POS
                          const res = await api.mp.linkExistingPos({ posExternalId: mpPosExternalId.trim() })
                          if (!res.ok) return toast.error(res.error || 'No se pudo vincular el POS')
                          setMpPosData(res)
                          if (res.qr_image) setMpQrImageUrl(res.qr_image)
                          if (res.qr_pdf)   setMpQrPdfUrl(res.qr_pdf)
                          toast.success('Punto de venta vinculado y verificado')
                        } catch (e) { toast.error(e.message || 'Error') }
                        finally { setMpSavingExternalId(false) }
                      }}
                      className="no-drag btn-primary px-4 py-2 rounded-lg text-sm whitespace-nowrap disabled:opacity-50"
                    >
                      {mpSavingExternalId ? 'Verificando…' : 'Guardar y verificar'}
                    </button>
                  </div>
                  <p className="text-xs text-zinc-600 mt-1">Debe coincidir exactamente con el External ID del POS en tu cuenta de Mercado Pago.</p>
                </div>

                {mpQrImageUrl && (
                  <div className="flex flex-col items-center gap-3 p-4 bg-white rounded-xl">
                    <img src={mpQrImageUrl} alt="QR Mercado Pago" className="w-48 h-48 object-contain" />
                    <p className="text-xs text-black/60 text-center">{mpPosData.pos_name || 'Caja principal'}</p>
                  </div>
                )}

                <div className="flex gap-2 flex-wrap">
                  {mpQrImageUrl && (
                    <button
                      onClick={() => {
                        const bizName = form.business_name || 'DELPA'
                        const w = window.open('', '_blank', 'width=440,height=560')
                        w.document.write(`<!DOCTYPE html><html><head><meta charset="utf-8"><title>QR ${bizName}</title>
<style>*{box-sizing:border-box;margin:0;padding:0}body{font-family:Arial,sans-serif;text-align:center;padding:28px;background:#fff}
h2{font-size:20px;font-weight:bold;margin-bottom:4px}
.sub{color:#444;font-size:13px;margin:4px 0 10px}
img{width:280px;height:280px;display:block;margin:0 auto 10px;object-fit:contain}
.tip{color:#888;font-size:11px}
@media print{@page{size:A6;margin:4mm}}</style>
</head><body>
<h2>${bizName}</h2>
<p class="sub">Escanéame para pagar</p>
<img src="${mpQrImageUrl}" alt="QR Mercado Pago">
<p class="tip">${mpPosData.pos_name || 'Punto de venta'} · Mercado Pago</p>
<script>window.onload=()=>{window.print();setTimeout(()=>window.close(),1000)}<\/script>
</body></html>`)
                        w.document.close()
                      }}
                      className="btn-primary no-drag flex items-center gap-2 px-4 py-2 rounded-lg text-sm"
                    >
                      <Printer size={14} /> Imprimir QR
                    </button>
                  )}
                  {mpQrPdfUrl && (
                    <button
                      onClick={() => api.shell.openExternal(mpQrPdfUrl)}
                      className="no-drag flex items-center gap-2 px-4 py-2 rounded-lg text-sm border border-border text-zinc-300 hover:text-white hover:border-zinc-500 transition-colors"
                    >
                      <FileText size={14} /> Ver PDF para imprimir
                    </button>
                  )}
                  <button
                    onClick={() => { setMpPosData(null); setMpQrImageUrl(null); setMpQrPdfUrl(null); setMpPosName('') }}
                    className="no-drag px-4 py-2 rounded-lg text-sm border border-border text-zinc-500 hover:text-red-400 hover:border-red-500/40 transition-colors"
                  >
                    Reconfigurar
                  </button>
                </div>
              </div>
            ) : (
              /* ── Formulario de configuración ── */
              <div className="space-y-3">
                <p className="text-xs text-zinc-500">
                  DELPA creará la sucursal y el punto de venta en tu cuenta de Mercado Pago automáticamente. El QR generado es fijo — imprimilo en el mostrador. Cada vez que cobres con MP QR, DELPA cargará el monto exacto automáticamente.
                </p>
                <div>
                  <label className={labelCls}>Nombre del local</label>
                  <input
                    className={inputCls}
                    value={mpPosName}
                    onChange={e => setMpPosName(e.target.value)}
                    placeholder="Ej: Petalo Rosa"
                  />
                  <p className="text-xs text-zinc-600 mt-1">Se usará como nombre de la sucursal en Mercado Pago.</p>
                </div>
                <div>
                  <label className={labelCls}>Store ID (opcional)</label>
                  <input
                    className={`${inputCls} font-mono`}
                    value={mpManualStoreId}
                    onChange={e => setMpManualStoreId(e.target.value)}
                    placeholder="Dejalo vacío para crear la sucursal automáticamente"
                  />
                  <p className="text-xs text-zinc-600 mt-1">
                    Si la creación automática falla, creá la sucursal en <span className="text-zinc-400">Mercado Pago → Tu negocio → Sucursales</span> y pegá acá su Store ID. DELPA creará solo el punto de venta (POS) sobre esa sucursal.
                  </p>
                </div>
                <button
                  onClick={async () => {
                    if (!mpToken.trim()) return toast.error('Guardá el Access Token primero')
                    setMpCreatingPos(true)
                    try {
                      const res = await api.mp.createPos({
                        posName: mpPosName.trim() || 'Mi Local',
                        storeId: mpManualStoreId.trim() || undefined,
                      })
                      if (!res.ok) return toast.error(res.error || 'Error al configurar punto de venta')
                      setMpPosData(res)
                      if (res.qr_image) setMpQrImageUrl(res.qr_image)
                      if (res.qr_pdf)   setMpQrPdfUrl(res.qr_pdf)
                      toast.success('Punto de venta configurado correctamente')
                    } catch (e) { toast.error(e.message || 'Error') }
                    finally { setMpCreatingPos(false) }
                  }}
                  disabled={mpCreatingPos || !mpToken}
                  className="btn-primary no-drag flex items-center gap-2 px-4 py-2 rounded-lg text-sm disabled:opacity-40"
                >
                  <QrCode size={14} />
                  {mpCreatingPos ? 'Configurando... (puede tardar unos segundos)' : (mpManualStoreId.trim() ? 'Crear POS sobre Store ID' : 'Configurar punto de venta')}
                </button>
                {!mpToken && <p className="text-xs text-amber-500">Guardá el Access Token antes de continuar.</p>}

                {/* Alternativa: vincular un POS ya existente en la cuenta MP */}
                <div className="border-t border-border pt-3 mt-1 space-y-2">
                  <p className="text-xs text-zinc-500">¿Ya tenés un punto de venta creado en Mercado Pago? Vinculalo por su External ID (no crea uno nuevo).</p>
                  <div className="flex gap-2">
                    <input
                      className={`${inputCls} font-mono`}
                      value={mpPosExternalId}
                      onChange={e => setMpPosExternalId(e.target.value)}
                      placeholder="petalogestion"
                    />
                    <button
                      disabled={mpLinking || !mpToken || !mpPosExternalId.trim()}
                      onClick={async () => {
                        setMpLinking(true)
                        try {
                          const res = await api.mp.linkExistingPos({ posExternalId: mpPosExternalId.trim() })
                          if (!res.ok) return toast.error(res.error || 'No se pudo vincular el POS')
                          setMpPosData(res)
                          if (res.qr_image) setMpQrImageUrl(res.qr_image)
                          if (res.qr_pdf)   setMpQrPdfUrl(res.qr_pdf)
                          toast.success('Punto de venta vinculado correctamente')
                        } catch (e) { toast.error(e.message || 'Error') }
                        finally { setMpLinking(false) }
                      }}
                      className="no-drag flex items-center gap-2 px-4 py-2 rounded-lg text-sm border border-border text-zinc-300 hover:text-white hover:border-zinc-500 transition-colors whitespace-nowrap disabled:opacity-40"
                    >
                      {mpLinking ? 'Vinculando…' : 'Vincular POS existente'}
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>

          <div className="border-t border-border pt-4 space-y-2">
            <p className="text-xs font-medium text-zinc-400 uppercase tracking-wider">¿Cómo funciona?</p>
            <ol className="text-xs text-zinc-500 space-y-1.5 list-decimal list-inside">
              <li>Guardá el Access Token de producción y probá la conexión.</li>
              <li>Creá el punto de venta e imprimí el QR en el mostrador.</li>
              <li>En Ventas seleccioná <span className="text-zinc-300">"Mercado Pago QR"</span> → INGRESAR.</li>
              <li>DELPA carga el monto exacto en el QR automáticamente.</li>
              <li>El cliente escanea y paga — el sistema confirma solo.</li>
            </ol>
          </div>
        </div>
      )}

      {/* ── Tab: Usuarios ── */}
      {tab === 'usuarios' && (
        <div className="max-w-2xl space-y-6">
          {/* User list */}
          <div className="bg-card border border-border rounded-xl overflow-hidden">
            <div className="px-4 py-3 border-b border-border flex items-center justify-between">
              <h3 className="text-sm font-medium text-white">Usuarios del sistema</h3>
              <button
                onClick={() => { setUserEditing(null); setUserForm({ username: '', password: '', role: 'vendedor', seller_name: '' }); setUserShowPw(false) }}
                className="btn-primary no-drag flex items-center gap-2 px-3 py-1.5 rounded-lg text-sm"
              >
                <Plus size={13} /> Nuevo usuario
              </button>
            </div>
            <div className="divide-y divide-border">
              {users.length === 0 ? (
                <div className="py-8 text-center text-zinc-600 text-sm">Sin usuarios registrados</div>
              ) : users.map(u => (
                <div key={u.id} className="flex items-center gap-3 px-4 py-3">
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="text-sm text-white font-medium">{u.username}</span>
                      <span className={cn('text-xs px-2 py-0.5 rounded-full border',
                        u.role === 'admin'
                          ? 'bg-accent/10 border-accent/30 text-accent'
                          : 'bg-zinc-800 border-zinc-700 text-zinc-400')}>
                        {u.role === 'admin' ? 'Admin' : 'Vendedor'}
                      </span>
                      {!u.active && <span className="text-xs text-red-400">Inactivo</span>}
                    </div>
                    {u.seller_name && <p className="text-xs text-zinc-500 mt-0.5">Vendedora: {u.seller_name}</p>}
                  </div>
                  <button
                    onClick={() => {
                      setUserEditing(u)
                      setUserForm({ username: u.username, password: '', role: u.role, seller_name: u.seller_name || '' })
                      setUserNewPw('')
                      setUserShowPw(false)
                    }}
                    className="no-drag p-2 text-zinc-500 hover:text-zinc-200 rounded-lg hover:bg-white/5 transition-colors"
                  >
                    <Edit3 size={13} />
                  </button>
                  <button
                    onClick={async () => {
                      if (!window.confirm(`¿Eliminar usuario "${u.username}"?`)) return
                      try {
                        const res = await api.auth.users.delete(u.id)
                        if (res.ok) { toast.success('Usuario eliminado'); loadUsers() }
                        else toast.error(res.error || 'Error al eliminar')
                      } catch (e) { toast.error(e.message) }
                    }}
                    className="no-drag p-2 text-zinc-500 hover:text-red-400 rounded-lg hover:bg-red-500/5 transition-colors"
                  >
                    <Trash2 size={13} />
                  </button>
                </div>
              ))}
            </div>
          </div>

          {/* Create / Edit form */}
          <div className="bg-card border border-border rounded-xl p-5 space-y-4">
            <h3 className="text-sm font-medium text-white">
              {userEditing ? `Editar: ${userEditing.username}` : 'Crear usuario'}
            </h3>

            {!userEditing && (
              <div>
                <label className={labelCls}>Nombre de usuario</label>
                <input
                  className={inputCls}
                  value={userForm.username}
                  onChange={e => setUserForm(f => ({ ...f, username: e.target.value }))}
                  placeholder="Ej: maria"
                  autoComplete="off"
                />
              </div>
            )}

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className={labelCls}>Rol</label>
                <select className={inputCls} value={userForm.role} onChange={e => setUserForm(f => ({ ...f, role: e.target.value }))}>
                  <option value="vendedor">Vendedor</option>
                  <option value="admin">Admin</option>
                </select>
              </div>
              <div>
                <label className={labelCls}>Vendedora asociada</label>
                <select className={inputCls} value={userForm.seller_name} onChange={e => setUserForm(f => ({ ...f, seller_name: e.target.value }))}>
                  <option value="">Sin asignar</option>
                  {sellers.map(s => <option key={s.name} value={s.name}>{s.name}</option>)}
                </select>
              </div>
            </div>

            {!userEditing && (
              <div>
                <label className={labelCls}>Contraseña</label>
                <div className="relative">
                  <input
                    type={userShowPw ? 'text' : 'password'}
                    className={`${inputCls} pr-10`}
                    value={userForm.password}
                    onChange={e => setUserForm(f => ({ ...f, password: e.target.value }))}
                    placeholder="••••••••"
                    autoComplete="new-password"
                  />
                  <button type="button" onClick={() => setUserShowPw(v => !v)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-zinc-500 hover:text-zinc-300 no-drag">
                    {userShowPw ? <EyeOff size={14} /> : <Eye size={14} />}
                  </button>
                </div>
              </div>
            )}

            <div className="flex gap-3 pt-1">
              <button
                onClick={async () => {
                  if (userSaving) return
                  setUserSaving(true)
                  try {
                    let res
                    if (userEditing) {
                      res = await api.auth.users.update(userEditing.id, { role: userForm.role, seller_name: userForm.seller_name })
                    } else {
                      if (!userForm.username.trim()) { toast.error('Ingresá un nombre de usuario'); return }
                      if (!userForm.password) { toast.error('Ingresá una contraseña'); return }
                      res = await api.auth.users.create(userForm)
                    }
                    if (res.ok) {
                      toast.success(userEditing ? 'Usuario actualizado' : 'Usuario creado')
                      setUserEditing(null)
                      setUserForm({ username: '', password: '', role: 'vendedor', seller_name: '' })
                      loadUsers()
                    } else toast.error(res.error || 'Error')
                  } catch (e) { toast.error(e.message) }
                  finally { setUserSaving(false) }
                }}
                disabled={userSaving}
                className="btn-primary no-drag px-5 py-2 rounded-lg text-sm disabled:opacity-50"
              >
                {userSaving ? 'Guardando...' : userEditing ? 'Actualizar' : 'Crear usuario'}
              </button>
              {userEditing && (
                <button
                  onClick={() => { setUserEditing(null); setUserForm({ username: '', password: '', role: 'vendedor', seller_name: '' }) }}
                  className="px-4 py-2 text-sm text-zinc-400 hover:text-white rounded-lg hover:bg-white/5"
                >
                  Cancelar
                </button>
              )}
            </div>

            {/* Change password (only when editing) */}
            {userEditing && (
              <div className="border-t border-border pt-4 space-y-3">
                <h4 className="text-xs text-zinc-500 uppercase tracking-wider">Cambiar contraseña</h4>
                <div className="relative">
                  <input
                    type={userShowPw ? 'text' : 'password'}
                    className={`${inputCls} pr-10`}
                    value={userNewPw}
                    onChange={e => setUserNewPw(e.target.value)}
                    placeholder="Nueva contraseña..."
                    autoComplete="new-password"
                  />
                  <button type="button" onClick={() => setUserShowPw(v => !v)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-zinc-500 hover:text-zinc-300 no-drag">
                    {userShowPw ? <EyeOff size={14} /> : <Eye size={14} />}
                  </button>
                </div>
                <button
                  onClick={async () => {
                    if (!userNewPw.trim()) return toast.error('Ingresá la nueva contraseña')
                    try {
                      const res = await api.auth.users.changePassword(userEditing.id, userNewPw)
                      if (res.ok) { toast.success('Contraseña actualizada'); setUserNewPw('') }
                      else toast.error(res.error || 'Error')
                    } catch (e) { toast.error(e.message) }
                  }}
                  className="no-drag flex items-center gap-2 px-4 py-2 text-sm border border-border rounded-lg text-zinc-400 hover:text-white hover:border-accent transition-colors"
                >
                  Actualizar contraseña
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ── Tab: Pagos & Drive ── */}
      {tab === 'payments' && (
        <div className="max-w-lg space-y-8">
          {/* Payment methods */}
          <div>
            <h3 className="text-sm font-medium text-white mb-1">Medios de pago personalizados</h3>
            <p className="text-xs text-zinc-500 mb-4">Se agregan a los predeterminados (Efectivo, Transferencia, etc.)</p>
            <TagList
              items={paymentMethods}
              placeholder="Ej: Cripto, Cheque..."
              onAdd={v => { const next = [...paymentMethods, v]; setPaymentMethods(next); saveArray('custom_payment_methods', next) }}
              onRemove={v => { const next = paymentMethods.filter(p => p !== v); setPaymentMethods(next); saveArray('custom_payment_methods', next) }}
            />
          </div>

          {/* Medio de pago por defecto (v3.4.1) */}
          <PaymentDefaultSetting />

          {/* Google Drive */}
          <div className="border-t border-border pt-6">
            <h3 className="text-sm font-medium text-white mb-1 flex items-center gap-2">
              <Cloud size={15} className={gdStatus.connected ? 'text-accent' : gdStatus.tokenInvalid ? 'text-red-400' : 'text-zinc-500'} />
              Google Drive Backup
            </h3>

            {gdStatus.notConfigured ? (
              <div className="mt-3 p-4 bg-amber-500/10 border border-amber-500/20 rounded-xl text-sm text-amber-400">
                <p className="font-medium mb-1">Credenciales no configuradas</p>
                <p className="text-xs text-amber-500/80">Completá CLIENT_ID y CLIENT_SECRET en <code className="bg-black/30 px-1 rounded">main/ipc/googledrive.js</code> con las credenciales de tu proyecto en Google Cloud Console.</p>
              </div>
            ) : gdStatus.tokenInvalid ? (
              <div className="mt-3 space-y-3">
                <div className="p-3 bg-red-500/10 border border-red-500/20 rounded-xl flex items-start gap-3">
                  <AlertCircle size={15} className="text-red-400 shrink-0 mt-0.5" />
                  <div>
                    <p className="text-sm font-medium text-red-300">Sesión expirada o permisos insuficientes</p>
                    <p className="text-xs text-red-400/80 mt-0.5">El token de Google Drive expiró, fue revocado, o no tiene los permisos necesarios para subir archivos. Reconectá tu cuenta para continuar.</p>
                  </div>
                </div>
                <button
                  onClick={async () => {
                    await api.googledrive.clearTokens().catch(() => {})
                    handleGdAuth()
                  }}
                  disabled={gdLoading}
                  className="no-drag flex items-center gap-2 px-4 py-2 rounded-lg text-sm bg-red-600 hover:bg-red-500 text-white transition-colors disabled:opacity-50"
                >
                  <Cloud size={13} />
                  {gdLoading ? 'Abriendo navegador...' : 'Reconectar Google Drive'}
                </button>
              </div>
            ) : gdStatus.connected ? (
              <div className="mt-3 space-y-3">
                <div className="flex items-center gap-2 text-sm">
                  <Cloud size={14} className="text-accent" />
                  <span className="text-zinc-300">{gdStatus.email}</span>
                  <span className="text-xs text-zinc-600 ml-auto">
                    {gdStatus.lastBackupAt
                      ? `Último backup: ${new Date(gdStatus.lastBackupAt).toLocaleString('es-AR')}`
                      : 'Sin backups aún'}
                  </span>
                </div>
                <div className="flex gap-2">
                  <button
                    onClick={handleGdBackup}
                    disabled={gdLoading}
                    className="btn-primary no-drag flex items-center gap-2 px-4 py-2 rounded-lg text-sm"
                  >
                    <RefreshCw size={13} className={gdLoading ? 'animate-spin' : ''} />
                    {gdLoading ? 'Sincronizando...' : 'Sincronizar ahora'}
                  </button>
                  <button
                    onClick={handleGdDisconnect}
                    className="no-drag flex items-center gap-2 px-4 py-2 text-sm border border-border rounded-lg text-zinc-500 hover:text-red-400 hover:border-red-500/30 transition-colors"
                  >
                    <Unlink size={13} /> Desconectar
                  </button>
                </div>
              </div>
            ) : (
              <div className="mt-3 space-y-3">
                <p className="text-xs text-zinc-500">Conectá tu cuenta de Google para hacer backups automáticos de la base de datos a Google Drive.</p>
                <button
                  onClick={handleGdAuth}
                  disabled={gdLoading}
                  className="btn-primary no-drag flex items-center gap-2 px-4 py-2 rounded-lg text-sm"
                >
                  <Cloud size={13} />
                  {gdLoading ? 'Abriendo navegador...' : 'Conectar Google Drive'}
                </button>
              </div>
            )}
          </div>

          {/* ── Stock en Drive (v3.4.0) ── */}
          <DriveStockSection />

          {/* ── Backup cifrado ── */}
          <BackupSection />

        </div>
      )}

      {/* ── Tab: Seguridad ── */}
      {tab === 'seguridad' && (
        <div className="max-w-lg space-y-5">
          {/* Sesión actual */}
          <div className="p-4 rounded-xl bg-card border border-border flex items-center justify-between">
            <div>
              <p className="text-[10px] text-zinc-500 uppercase tracking-wider mb-0.5">Sesión actual</p>
              <p className="text-sm text-white font-medium">{sessionUser?.username || '—'}
                <span className="text-zinc-500 font-normal"> · {sessionUser?.role === 'admin' ? 'Administrador' : 'Vendedor'}</span></p>
            </div>
            <button onClick={() => sessionLogout()} className="flex items-center gap-2 border border-border hover:border-red-500/50 text-zinc-400 hover:text-red-400 px-3 py-2 rounded-lg text-sm no-drag">
              <Lock size={14} /> Cerrar sesión
            </button>
          </div>

          {/* Mantener sesión activa */}
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-sm text-white font-medium">Mantener sesión activa</p>
                <p className="text-xs text-zinc-500 mt-0.5">La sesión no expira mientras la app esté abierta.</p>
              </div>
              <button onClick={() => setSessionForm(s => ({ ...s, keep_session_active: s.keep_session_active === '1' ? '0' : '1' }))}
                className={cn('relative w-11 h-6 rounded-full transition-colors no-drag', sessionForm.keep_session_active === '1' ? 'bg-accent' : 'bg-zinc-700')}>
                <span className={cn('absolute top-0.5 w-5 h-5 bg-white rounded-full transition-transform', sessionForm.keep_session_active === '1' ? 'translate-x-5' : 'translate-x-0.5')} />
              </button>
            </div>

            {sessionForm.keep_session_active !== '1' && (
              <div className="max-w-xs">
                <label className={labelCls}>Cerrar sesión tras inactividad (minutos)</label>
                <input type="number" min="1" className={inputCls}
                  value={sessionForm.session_timeout_minutes}
                  onChange={e => setSessionForm(s => ({ ...s, session_timeout_minutes: e.target.value }))} />
                <p className="text-[10px] text-zinc-600 mt-0.5">Default 480 (8 horas). Cualquier actividad reinicia el reloj.</p>
              </div>
            )}
          </div>

          <button onClick={saveSession} disabled={sessionSaving} className="btn-primary no-drag px-5 py-2 rounded-lg text-sm">
            {sessionSaving ? 'Guardando...' : 'Guardar configuración'}
          </button>
        </div>
      )}

      {/* ── Tab: Fidelización ── */}
      {tab === 'fidelizacion' && (
        <div className="max-w-lg space-y-6">
          <p className="text-sm text-zinc-500">Configurá el sistema de puntos para premiar a tus clientas frecuentes.</p>

          {/* Enable toggle */}
          <div className="flex items-center justify-between bg-card border border-border rounded-xl px-4 py-3">
            <div>
              <p className="text-sm text-white font-medium">Sistema de puntos</p>
              <p className="text-xs text-zinc-500 mt-0.5">Sumar puntos automáticamente en cada venta con cliente</p>
            </div>
            <button
              onClick={() => setPointsForm(p => ({ ...p, points_enabled: p.points_enabled === '1' ? '0' : '1' }))}
              className={cn('no-drag relative w-10 h-5 rounded-full transition-colors',
                pointsForm.points_enabled === '1' ? 'bg-accent' : 'bg-zinc-700')}
            >
              <span className={cn('absolute top-0.5 w-4 h-4 rounded-full bg-white transition-transform shadow',
                pointsForm.points_enabled === '1' ? 'translate-x-5' : 'translate-x-0.5')} />
            </button>
          </div>

          <div className={cn('space-y-4', pointsForm.points_enabled !== '1' && 'opacity-50 pointer-events-none')}>
            <div className="grid grid-cols-3 gap-3">
              <div>
                <label className={labelCls}>Pesos por 1 punto</label>
                <input
                  type="number" min="1" className={inputCls}
                  value={pointsForm.points_per_pesos}
                  onChange={e => setPointsForm(p => ({ ...p, points_per_pesos: e.target.value }))}
                />
                <p className="text-[10px] text-zinc-600 mt-0.5">Ej: 1000 = cada $1000 suma 1 punto</p>
              </div>
              <div>
                <label className={labelCls}>Valor del punto ($)</label>
                <input
                  type="number" min="1" className={inputCls}
                  value={pointsForm.point_value}
                  onChange={e => setPointsForm(p => ({ ...p, point_value: e.target.value }))}
                />
                <p className="text-[10px] text-zinc-600 mt-0.5">Ej: 100 = 1 punto = $100 de dto.</p>
              </div>
              <div>
                <label className={labelCls}>Puntos mínimos canje</label>
                <input
                  type="number" min="1" className={inputCls}
                  value={pointsForm.points_min_redeem}
                  onChange={e => setPointsForm(p => ({ ...p, points_min_redeem: e.target.value }))}
                />
                <p className="text-[10px] text-zinc-600 mt-0.5">Puntos mínimos para canjear</p>
              </div>
              <div>
                <label className={labelCls}>Vencimiento de puntos (días)</label>
                <input
                  type="number" min="1" className={inputCls}
                  value={pointsForm.points_expiry_days}
                  onChange={e => setPointsForm(p => ({ ...p, points_expiry_days: e.target.value }))}
                />
                <p className="text-[10px] text-zinc-600 mt-0.5">Default 180 (6 meses). Se reinicia al acumular.</p>
              </div>
            </div>

            {/* Preview */}
            {pointsForm.points_enabled === '1' && (
              <div className="p-3 bg-accent/5 border border-accent/20 rounded-xl text-xs text-zinc-400 space-y-1">
                <p className="text-accent font-medium">Vista previa del programa</p>
                <p>• Cada ${Number(pointsForm.points_per_pesos).toLocaleString()} de compra = 1 punto</p>
                <p>• 1 punto = ${Number(pointsForm.point_value).toLocaleString()} de descuento</p>
                <p>• Mínimo para canjear: {pointsForm.points_min_redeem} puntos</p>
                <p>• Con {pointsForm.points_min_redeem} puntos la clienta obtiene ${(Number(pointsForm.points_min_redeem) * Number(pointsForm.point_value)).toLocaleString()} de descuento</p>
              </div>
            )}
          </div>

          <div className="border-t border-border pt-4">
            <p className="text-[10px] text-zinc-500 uppercase tracking-wider mb-2">Tickets de cambio</p>
            <div className="max-w-xs">
              <label className={labelCls}>Validez de tickets de cambio (días)</label>
              <input
                type="number" min="1" className={inputCls}
                value={pointsForm.change_ticket_days}
                onChange={e => setPointsForm(p => ({ ...p, change_ticket_days: e.target.value }))}
              />
              <p className="text-[10px] text-zinc-600 mt-0.5">Default 30. Los tickets vencen a los N días de emitidos.</p>
            </div>
          </div>

          <button onClick={savePoints} disabled={pointsSaving} className="btn-primary no-drag px-5 py-2 rounded-lg text-sm">
            {pointsSaving ? 'Guardando...' : 'Guardar configuración'}
          </button>
        </div>
      )}

      {/* ── Tab: Logs técnicos ── */}
      {tab === 'logstecnicos' && (
        <div className="space-y-4">
          <div>
            <h3 className="text-white font-medium flex items-center gap-2"><ScrollText size={16} className="text-accent" /> Logs técnicos</h3>
            <p className="text-sm text-zinc-500 mt-1">
              Registro técnico para diagnóstico rápido: errores, queries lentas y operaciones críticas (caja, backup, sync). Se guardan los últimos 1000. Para enviar a soporte, usá “Exportar”.
            </p>
          </div>

          {/* Toolbar */}
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex gap-1 bg-[#0a0a0a] border border-border rounded-lg p-0.5">
              {[
                { v: '', label: 'Todos' },
                { v: 'error', label: 'Errores' },
                { v: 'warn', label: 'Warnings' },
                { v: 'info', label: 'Info' },
              ].map(o => (
                <button key={o.v} onClick={() => setTechLevel(o.v)}
                  className={cn('no-drag px-3 py-1.5 rounded-md text-xs transition-colors',
                    techLevel === o.v ? 'bg-accent/15 text-accent font-medium' : 'text-zinc-500 hover:text-zinc-200')}>
                  {o.label}
                </button>
              ))}
            </div>
            <select value={techModule} onChange={e => setTechModule(e.target.value)} className={`${inputCls} max-w-[170px]`}>
              <option value="">Todos los módulos</option>
              {techModules.map(m => <option key={m} value={m}>{m}</option>)}
            </select>
            <button onClick={loadTechLogs} disabled={techLoading}
              className="no-drag flex items-center gap-2 text-sm px-3 py-2 rounded-lg border border-border text-zinc-300 hover:text-white hover:bg-white/[0.05] disabled:opacity-50">
              <RefreshCw size={14} className={techLoading ? 'animate-spin' : ''} /> Actualizar
            </button>
            <button onClick={exportTechLogs} disabled={techLogs.length === 0}
              className="no-drag flex items-center gap-2 text-sm px-3 py-2 rounded-lg border border-border text-zinc-300 hover:text-white hover:bg-white/[0.05] disabled:opacity-50">
              <Download size={14} /> Exportar
            </button>
            <button onClick={() => setTechClearConfirm(true)} disabled={techLogs.length === 0}
              className="no-drag flex items-center gap-2 text-sm px-3 py-2 rounded-lg border border-red-500/30 text-red-400 hover:bg-red-500/[0.08] disabled:opacity-50">
              <Trash2 size={14} /> Limpiar
            </button>
          </div>

          {/* Tabla */}
          <div className="bg-card border border-border rounded-xl overflow-hidden">
            <div className="grid text-[11px] text-zinc-500 uppercase px-4 py-2.5 border-b border-border bg-surface"
              style={{ gridTemplateColumns: '150px 70px 100px 1fr' }}>
              <span>Fecha</span><span>Nivel</span><span>Módulo</span><span>Mensaje</span>
            </div>
            {techLoading ? (
              <div className="p-8 text-center text-sm text-zinc-500">Cargando…</div>
            ) : techLogs.length === 0 ? (
              <div className="p-8 text-center text-sm text-zinc-500">Sin registros{techLevel || techModule ? ' con esos filtros' : ' — todo tranquilo 👌'}.</div>
            ) : (
              <div className="divide-y divide-border max-h-[520px] overflow-y-auto">
                {techLogs.map(log => {
                  const open = techExpanded === log.id
                  const tone = log.level === 'error' ? 'bg-red-500/15 text-red-400'
                    : log.level === 'warn' ? 'bg-amber-500/15 text-amber-400'
                    : 'bg-zinc-500/15 text-zinc-400'
                  return (
                    <div key={log.id}>
                      <button onClick={() => setTechExpanded(open ? null : log.id)}
                        className="no-drag w-full grid items-center px-4 py-2.5 text-sm text-left hover:bg-white/[0.03]"
                        style={{ gridTemplateColumns: '150px 70px 100px 1fr' }}>
                        <span className="text-zinc-500 text-xs">{formatDateTime(log.created_at)}</span>
                        <span><span className={cn('px-2 py-0.5 rounded-full text-[10px] font-bold uppercase', tone)}>{log.level}</span></span>
                        <span className="text-zinc-400 text-xs truncate">{log.module || '—'}</span>
                        <span className="text-zinc-200 truncate">{log.message}</span>
                      </button>
                      {open && (
                        <div className="px-4 pb-3 pt-1 bg-[#0a0a0a]" style={{ paddingLeft: '166px' }}>
                          <p className="text-sm text-zinc-300 whitespace-pre-wrap break-words">{log.message}</p>
                          {log.detail && <pre className="mt-2 text-[11px] text-zinc-500 whitespace-pre-wrap break-words font-mono bg-black/40 border border-border rounded-lg p-3 max-h-64 overflow-auto">{log.detail}</pre>}
                        </div>
                      )}
                    </div>
                  )
                })}
              </div>
            )}
          </div>
          {techLogs.length > 0 && <p className="text-xs text-zinc-600">{techLogs.length} registro{techLogs.length !== 1 ? 's' : ''} (máx. 1000, se purgan los más viejos).</p>}

          {techClearConfirm && (
            <Modal open title="Limpiar logs técnicos" onClose={() => setTechClearConfirm(false)} width="max-w-sm">
              <p className="text-sm text-zinc-400">¿Borrás todos los logs técnicos? Esta acción no se puede deshacer.</p>
              <div className="flex justify-end gap-3 mt-6 pt-4 border-t border-border">
                <button onClick={() => setTechClearConfirm(false)} className="px-4 py-2 text-sm text-zinc-400 hover:text-white rounded-lg hover:bg-white/5">Cancelar</button>
                <button onClick={clearTechLogs} className="no-drag px-5 py-2 bg-red-600 hover:bg-red-500 text-white text-sm rounded-lg font-medium">Limpiar</button>
              </div>
            </Modal>
          )}
        </div>
      )}

      {/* ── Tab: Red de locales ── */}
      {tab === 'red' && (
        <div className="max-w-2xl space-y-6">
          <div>
            <h3 className="text-white font-medium flex items-center gap-2"><Network size={16} className="text-accent" /> Red de locales</h3>
            <p className="text-sm text-zinc-500 mt-1">
              Conectá esta instalación con tus otras sucursales y depósito. Cada local tiene su propia base de datos
              y su propio CUIT para facturar. Para compartir el stock, poné el mismo <span className="text-zinc-300">código de red</span>
              en todas las sucursales (así se agrupan aunque tengan CUITs distintos). Si no usás código, se agrupan por CUIT.
            </p>
          </div>

          {/* Identificador de la red: código de red o, si no hay, CUIT */}
          {netInfo && !netInfo.cuit && !netCfg.network_code ? (
            <div className="p-4 bg-amber-500/10 border border-amber-500/20 rounded-xl text-sm text-amber-300 flex items-start gap-3">
              <AlertCircle size={18} className="shrink-0 mt-0.5" />
              <div>
                <p className="font-medium text-amber-200">Falta un identificador de red</p>
                <p className="mt-1 text-amber-300/80">Poné un <span className="font-medium">código de red</span> abajo (para sucursales con CUITs distintos) o cargá el CUIT del negocio en <span className="font-medium">Configuración → Negocio</span>.</p>
              </div>
            </div>
          ) : netInfo && (
            <div className="flex items-center gap-2 text-sm text-zinc-400 bg-card border border-border rounded-lg px-4 py-2.5">
              <ShieldCheck size={14} className="text-emerald-400" />
              {netCfg.network_code
                ? <>Red por código: <span className="text-white font-mono">{netCfg.network_code}</span></>
                : <>CUIT de la red: <span className="text-white font-mono">{netInfo.cuit}</span></>}
            </div>
          )}

          {/* Código de red (multi-CUIT) */}
          <div>
            <label className={labelCls}>Código de red <span className="text-zinc-500 font-normal">(opcional, para sucursales con CUITs distintos)</span></label>
            <input
              className={cn(inputCls, 'font-mono tracking-wide')}
              value={netCfg.network_code}
              onChange={e => setNetCfg(p => ({ ...p, network_code: e.target.value.toUpperCase().replace(/[^A-Z0-9\-]/g, '') }))}
              placeholder="Ej: DELPA-MARIA-2026" maxLength={40} />
            <p className="text-xs text-zinc-600 mt-1">
              Poné el <span className="text-zinc-400">mismo código</span> en cada sucursal que quiera compartir stock.
              Funciona como clave de la red: solo los locales con el mismo código se ven entre sí, sin importar su CUIT.
              Dejalo vacío para agrupar por CUIT (como antes).
            </p>
          </div>

          {/* Tipo de nodo */}
          <div>
            <label className={labelCls}>Tipo de este nodo</label>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 mt-2">
              {[
                { v: 'sucursal', label: 'Sucursal', desc: 'Vende al público', Icon: Store },
                { v: 'deposito', label: 'Depósito', desc: 'Distribuye a sucursales', Icon: Warehouse },
                { v: 'ambos',    label: 'Sucursal + depósito', desc: 'Ambas funciones', Icon: Boxes },
              ].map(({ v, label, desc, Icon }) => (
                <button key={v} type="button" onClick={() => setNetCfg(p => ({ ...p, branch_type: v }))}
                  className={cn('no-drag text-left p-4 rounded-xl border transition-colors',
                    netCfg.branch_type === v ? 'border-accent bg-accent/[0.08]' : 'border-border bg-card hover:border-zinc-600')}>
                  <Icon size={18} className={netCfg.branch_type === v ? 'text-accent' : 'text-zinc-400'} />
                  <p className="text-white font-medium mt-2">{label}</p>
                  <p className="text-xs text-zinc-500 mt-0.5">{desc}</p>
                </button>
              ))}
            </div>
          </div>

          {/* Nombre del nodo */}
          <div>
            <label className={labelCls}>Nombre de este local</label>
            <input className={inputCls} value={netCfg.branch_name}
              onChange={e => setNetCfg(p => ({ ...p, branch_name: e.target.value }))}
              placeholder={form.business_name || 'Ej: Local Centro'} />
            <p className="text-xs text-zinc-600 mt-1">Con este nombre aparece este local en el stock unificado de la red. Si lo dejás vacío se usa el nombre del negocio.</p>
          </div>

          {/* Compartir stock */}
          <label className="flex items-center justify-between gap-4 bg-card border border-border rounded-xl px-4 py-3 cursor-pointer no-drag">
            <div>
              <p className="text-white text-sm font-medium">Compartir mi stock con la red</p>
              <p className="text-xs text-zinc-500 mt-0.5">Sube tu inventario cada 15 minutos para que las demás sucursales lo vean.</p>
            </div>
            <input type="checkbox" checked={netCfg.branch_share_stock !== '0'}
              onChange={e => setNetCfg(p => ({ ...p, branch_share_stock: e.target.checked ? '1' : '0' }))}
              className="w-5 h-5 accent-[var(--accent,#6366f1)]" />
          </label>

          {/* Info técnica */}
          <div className="text-xs text-zinc-500 space-y-1 border-t border-border pt-4">
            {netInfo?.hardwareId && <p>ID de este equipo: <span className="font-mono text-zinc-400">{netInfo.hardwareId.slice(0, 12)}</span></p>}
            {netInfo?.lastSyncAt && <p>Último envío de stock: <span className="text-zinc-400">{formatDateTime(netInfo.lastSyncAt)}</span></p>}
          </div>

          <div className="flex items-center gap-3 pt-2">
            <button onClick={saveNet} disabled={netSaving} className="btn-primary no-drag px-5 py-2 text-sm rounded-lg disabled:opacity-50">
              {netSaving ? 'Guardando...' : 'Guardar configuración'}
            </button>
            <button onClick={netSyncNow} disabled={netSyncing || (netInfo && !netInfo.cuit && !netCfg.network_code)}
              className="no-drag flex items-center gap-2 text-sm px-4 py-2 rounded-lg border border-border text-zinc-300 hover:text-white hover:bg-white/[0.05] disabled:opacity-50">
              <RefreshCw size={14} className={netSyncing ? 'animate-spin' : ''} /> {netSyncing ? 'Enviando...' : 'Subir mi stock ahora'}
            </button>
          </div>
        </div>
      )}

      {/* ── Tab: Gastos Fijos ── */}
      {tab === 'gastosfijos' && (
        <div className="max-w-lg space-y-5">
          <div>
            <p className="text-sm text-zinc-500">Registrá los gastos fijos mensuales para calcular la rentabilidad real del negocio.</p>
            <p className="text-xs text-zinc-600 mt-1">Total activo: <span className="text-accent font-semibold">
              {new Intl.NumberFormat('es-AR', { style: 'currency', currency: 'ARS' }).format(fixedCosts.filter(c => c.active).reduce((s, c) => s + c.amount, 0))}
            </span>/mes</p>
          </div>

          {/* List */}
          <div className="bg-card border border-border rounded-xl overflow-hidden">
            {fixedCosts.length === 0 ? (
              <div className="py-8 text-center text-zinc-600 text-sm">Sin gastos fijos registrados</div>
            ) : fixedCosts.map(cost => (
              <div key={cost.id} className={`flex items-center gap-3 px-4 py-3 border-b border-border/50 last:border-0 ${!cost.active ? 'opacity-50' : ''}`}>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="text-sm text-white">{cost.name}</span>
                    <span className="text-[10px] bg-white/[0.06] border border-border px-2 py-0.5 rounded-full text-zinc-500">{cost.category}</span>
                  </div>
                  <p className="text-xs text-accent mt-0.5">{new Intl.NumberFormat('es-AR', { style: 'currency', currency: 'ARS' }).format(cost.amount)}/mes</p>
                </div>
                <button
                  onClick={async () => {
                    await api.fixedcosts.update({ id: cost.id, name: cost.name, amount: cost.amount, category: cost.category, active: !cost.active })
                    loadFixedCosts()
                  }}
                  className={`no-drag text-xs px-2 py-1 rounded-lg border transition-colors ${cost.active ? 'border-border text-zinc-500 hover:text-zinc-200' : 'border-accent/30 text-accent/60 hover:text-accent'}`}
                >
                  {cost.active ? 'Pausar' : 'Activar'}
                </button>
                <button
                  onClick={async () => {
                    await api.fixedcosts.delete(cost.id)
                    loadFixedCosts()
                    toast.success('Gasto eliminado')
                  }}
                  className="no-drag p-1.5 text-zinc-600 hover:text-red-400 transition-colors"
                >
                  <Trash2 size={13} />
                </button>
              </div>
            ))}
          </div>

          {/* Add form */}
          <div className="border-t border-border pt-4 space-y-3">
            <h4 className="text-xs text-zinc-500 uppercase tracking-wider">Agregar gasto fijo</h4>
            <div className="grid grid-cols-3 gap-2">
              <input value={fcForm.name} onChange={e => setFcForm(p => ({ ...p, name: e.target.value }))}
                placeholder="Nombre" className={`${inputCls} col-span-2`} />
              <input value={fcForm.category} onChange={e => setFcForm(p => ({ ...p, category: e.target.value }))}
                placeholder="Categoría" className={inputCls} />
            </div>
            <div className="flex gap-2">
              <input type="number" min="0" value={fcForm.amount} onChange={e => setFcForm(p => ({ ...p, amount: e.target.value }))}
                placeholder="Monto mensual" className={`${inputCls} flex-1`} />
              <button
                onClick={async () => {
                  if (!fcForm.name || !fcForm.amount) return toast.error('Completá nombre y monto')
                  setFcSaving(true)
                  try {
                    await api.fixedcosts.create(fcForm)
                    setFcForm({ name: '', amount: '', category: 'General' })
                    loadFixedCosts()
                    toast.success('Gasto fijo agregado')
                  } catch { toast.error('Error') }
                  finally { setFcSaving(false) }
                }}
                disabled={fcSaving}
                className="btn-primary no-drag flex items-center gap-2 px-4 py-2 rounded-lg text-sm disabled:opacity-50"
              >
                <Plus size={13} /> Agregar
              </button>
            </div>
          </div>

          {/* Monthly goal */}
          <div className="border-t border-border pt-4 space-y-3">
            <h4 className="text-sm font-medium text-white mb-1">Meta de ventas mensual</h4>
            <div className="flex gap-2">
              <input
                type="number" min="0" placeholder="Ej: 500000"
                defaultValue=""
                id="monthly-goal-input"
                className={`${inputCls} flex-1`}
                onBlur={async e => {
                  const v = e.target.value
                  await api.settings.set('monthly_goal', v || '0')
                  toast.success('Meta actualizada')
                }}
              />
              <span className="flex items-center text-zinc-500 text-sm">$/mes</span>
            </div>
            <p className="text-xs text-zinc-600">Se muestra como barra de progreso en el Dashboard.</p>
          </div>

          {/* Weekly summary */}
          <div className="border-t border-border pt-4">
            <h4 className="text-sm font-medium text-white mb-1">Resumen semanal por email</h4>
            <p className="text-xs text-zinc-500 mb-3">Se envía automáticamente todos los lunes a las 8 AM al email configurado. También podés enviarlo ahora.</p>
            <button
              onClick={async () => {
                setWeeklySending(true)
                try {
                  const r = await api.weeklySummary.send()
                  if (r.ok) toast.success('Resumen enviado correctamente')
                  else toast.error(r.error || 'Error al enviar')
                } catch (e) { toast.error(e.message || 'Error') }
                finally { setWeeklySending(false) }
              }}
              disabled={weeklySending}
              className="no-drag flex items-center gap-2 px-4 py-2 rounded-lg text-sm border border-border text-zinc-300 hover:text-white hover:border-accent transition-colors disabled:opacity-50"
            >
              <Send size={13} className={weeklySending ? 'animate-pulse' : ''} />
              {weeklySending ? 'Enviando...' : 'Enviar resumen ahora'}
            </button>
          </div>
        </div>
      )}

      {/* ── Tab: Módulos activos ── */}
      {tab === 'modulos' && sessionUser?.role === 'admin' && (
        <div className="max-w-2xl space-y-4">
          <div className="p-4 rounded-xl border border-border bg-[#0a0a0a]">
            <div className="flex items-start gap-3">
              <ToggleRight size={20} className="text-accent shrink-0 mt-0.5" />
              <div>
                <h3 className="text-sm font-semibold text-white">Módulos activos</h3>
                <p className="text-xs text-zinc-500 mt-1 leading-relaxed">
                  Activá sólo las funciones que usa tu negocio para simplificar la interfaz.
                  Los módulos desactivados desaparecen del menú al instante, sin reiniciar.
                  <span className="text-zinc-400"> Desactivar nunca borra datos ni credenciales</span>:
                  si lo volvés a activar, todo sigue como estaba.
                </p>
              </div>
            </div>
          </div>

          <div className="rounded-xl border border-border bg-[#0a0a0a] divide-y divide-border">
            {MODULES.map(m => {
              const enabled = m.locked ? true : !!moduleFlags[m.key]
              return (
                <div key={m.key} className="flex items-center gap-4 px-4 py-3">
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-medium text-white">{m.label}</span>
                      {m.locked && (
                        <span className="text-[10px] uppercase tracking-wider text-accent bg-accent/10 border border-accent/20 rounded px-1.5 py-0.5">
                          Siempre activo
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-zinc-500 mt-0.5">{m.desc}</p>
                  </div>
                  {m.locked ? (
                    <Lock size={16} className="text-zinc-600 shrink-0" />
                  ) : (
                    <button
                      type="button"
                      disabled={moduleSaving === m.key}
                      onClick={() => toggleModule(m.key, !enabled)}
                      role="switch"
                      aria-checked={enabled}
                      aria-label={`${enabled ? 'Desactivar' : 'Activar'} ${m.label}`}
                      className={cn(
                        'no-drag relative shrink-0 w-11 h-6 rounded-full transition-colors disabled:opacity-50',
                        enabled ? 'bg-accent' : 'bg-zinc-700'
                      )}
                    >
                      <span
                        className={cn(
                          'absolute top-0.5 left-0.5 w-5 h-5 rounded-full bg-white shadow transition-transform',
                          enabled && 'translate-x-5'
                        )}
                      />
                    </button>
                  )}
                </div>
              )
            })}
          </div>

          <p className="text-[11px] text-zinc-600 px-1">
            Ventas y Productos son el núcleo del sistema y no se pueden desactivar.
          </p>
        </div>
      )}

      {/* ── Tab: Licencia ── */}
      {tab === 'licencia' && (
        <div className="max-w-lg space-y-6">
          {/* Status */}
          <div className={cn('p-4 rounded-xl border flex items-start gap-3',
            licenseInfo?.status === 'active'
              ? 'bg-green-500/10 border-green-500/20'
              : licenseInfo?.status === 'trial'
                ? 'bg-amber-500/10 border-amber-500/20'
                : 'bg-red-500/10 border-red-500/20')}>
            <ShieldAlert size={18} className={cn('shrink-0 mt-0.5',
              licenseInfo?.status === 'active' ? 'text-green-400' :
              licenseInfo?.status === 'trial'  ? 'text-amber-400' : 'text-red-400')} />
            <div className="flex-1">
              <p className={cn('text-sm font-medium',
                licenseInfo?.status === 'active' ? 'text-green-300' :
                licenseInfo?.status === 'trial'  ? 'text-amber-300' : 'text-red-300')}>
                {licenseInfo?.status === 'active' ? 'Licencia activa' :
                 licenseInfo?.status === 'trial'  ? `Período de prueba — ${licenseInfo.daysRemaining} días restantes` :
                 'Período de prueba vencido'}
              </p>
              {licenseInfo?.installedAt && (
                <p className="text-xs text-zinc-500 mt-1">
                  Instalado: {new Date(licenseInfo.installedAt).toLocaleDateString('es-AR')}
                </p>
              )}
            </div>
          </div>

          {/* Hardware ID */}
          <div>
            <label className={labelCls}>Hardware ID de esta PC</label>
            <div className="flex items-center gap-2 bg-[#0a0a0a] border border-border rounded-lg px-3 py-2.5">
              <code className="flex-1 text-xs text-zinc-300 font-mono break-all">{licenseInfo?.hardwareId || '—'}</code>
              <button
                onClick={() => {
                  navigator.clipboard.writeText(licenseInfo?.hardwareId || '').catch(() => {})
                  setLicenseCopied(true)
                  setTimeout(() => setLicenseCopied(false), 2000)
                }}
                className="no-drag shrink-0 text-zinc-500 hover:text-zinc-200 transition-colors"
              >
                {licenseCopied ? <CheckCircle size={14} className="text-accent" /> : <Copy size={14} />}
              </button>
            </div>
            <p className="text-xs text-zinc-600 mt-1">Enviá este ID a tu proveedor para obtener el código de activación.</p>
          </div>

          {/* Activation */}
          {licenseInfo?.status !== 'active' && (
            <div className="space-y-3">
              <label className={labelCls}>Código de activación</label>
              <input
                className={`${inputCls} font-mono tracking-widest`}
                placeholder="XXXXX-XXXXX-XXXXX-XXXXX"
                value={licenseCode}
                onChange={e => setLicenseCode(e.target.value.toUpperCase())}
              />
              <button
                onClick={handleLicenseActivate}
                disabled={licenseActivating}
                className="btn-primary no-drag px-5 py-2 rounded-lg text-sm"
              >
                {licenseActivating ? 'Verificando...' : 'Activar licencia'}
              </button>
            </div>
          )}

          <div className="p-3 bg-white/[0.03] border border-border rounded-xl text-xs text-zinc-500 space-y-1">
            <p className="text-zinc-400 font-medium">Generador de códigos (para administradores)</p>
            <p>Desde la terminal: <code className="bg-black/30 px-1 rounded">node tools/generate-license.js &lt;HARDWARE_ID&gt;</code></p>
            <p className="text-zinc-600">El generador usa el mismo algoritmo que la validación interna.</p>
          </div>

          <SupportAndAbout />
        </div>
      )}

      {/* ── Tab: Actualizaciones ── */}
      {tab === 'actualizaciones' && <TabActualizaciones inputCls={inputCls} />}

      {/* ── Tab: Tutorial y ayuda ── */}
      {tab === 'ayuda' && <TabAyuda />}

      {tab === 'apariencia' && <TabApariencia username={sessionUser?.username} />}

      {/* ── Tab: Multi-caja / red local (solo admin) ── */}
      {tab === 'multicaja' && sessionUser?.role === 'admin' && <TabMultiCaja />}
      {tab === 'portal' && sessionUser?.role === 'admin' && <TabPortal />}
      {tab === 'rubro' && <TabRubro />}

      {/* ── Tab: Datos y reseteo (solo admin) ── */}
      {tab === 'reseteo' && sessionUser?.role === 'admin' && <TabReseteo />}

        </div>{/* end content */}
      </div>{/* end flex layout */}

      {/* Guías paso a paso (Email / AFIP) */}
      <GuideModal
        open={!!guide}
        onClose={() => setGuide(null)}
        headerIcon={guide?.headerIcon}
        title={guide?.title}
        subtitle={guide?.subtitle}
        steps={guide?.steps || []}
        finishLabel={guide?.finishLabel || '✅ Entendido'}
      />
    </motion.div>
  )
}

// ── Rubro del negocio ─────────────────────────────────────────────────────────────

function TabRubro() {
  const [rubro, setRubro] = useState(DEFAULT_RUBRO)
  const [saving, setSaving] = useState(false)
  useEffect(() => {
    api.settings.get('rubro').then(v => { if (v) setRubro(v) }).catch(() => {})
  }, [])
  const pick = async (v) => {
    setRubro(v); setSaving(true)
    try { await api.settings.set('rubro', v); toast.success('Rubro guardado') }
    catch { toast.error('No se pudo guardar') }
    finally { setSaving(false) }
  }
  return (
    <div className="max-w-2xl space-y-5">
      <div>
        <h3 className="text-base font-semibold text-white flex items-center gap-2"><Building2 size={16} className="text-accent" /> Rubro del negocio</h3>
        <p className="text-sm text-zinc-500 mt-1">
          Elegí tu rubro para adaptar la app. Por ejemplo, los rubros sin talles ocultan la grilla de talles
          en Productos y en la venta. Cambiarlo no borra nada: solo cambia cómo se cargan y se venden los productos.
        </p>
      </div>
      <div className="space-y-2">
        {RUBROS.map(r => (
          <button key={r.v} type="button" onClick={() => pick(r.v)} disabled={saving}
            className={cn('w-full text-left p-4 rounded-xl border transition-colors no-drag',
              rubro === r.v ? 'border-accent bg-accent/[0.08]' : 'border-border bg-card hover:border-zinc-600')}>
            <div className="flex items-center justify-between">
              <p className={cn('font-medium', rubro === r.v ? 'text-accent' : 'text-white')}>{r.label}</p>
              {rubro === r.v && <CheckCircle size={16} className="text-accent" />}
            </div>
            <p className="text-xs text-zinc-500 mt-0.5">{r.desc}</p>
          </button>
        ))}
      </div>
    </div>
  )
}

// ── Portal web (solo lectura, túnel Cloudflare) ───────────────────────────────────

function TabPortal() {
  const [status, setStatus] = useState(null)
  const [pin, setPin] = useState('')
  const [savingPin, setSavingPin] = useState(false)
  const [working, setWorking] = useState(false)
  const [copied, setCopied] = useState(false)
  const [centralUrl, setCentralUrl] = useState('')
  const [copiedUrl, setCopiedUrl] = useState(false)
  const [bkp, setBkp] = useState(null)      // { lastAt, configured }
  const [bkpBusy, setBkpBusy] = useState('')  // '' | 'up' | 'down'
  const [alertEmail, setAlertEmail] = useState('')
  const [ventaThreshold, setVentaThreshold] = useState('50000')
  const [alerts, setAlerts] = useState({ offline: true, stock0: true, ventaGrande: true, cajaCerrada: true })
  const [savingAlerts, setSavingAlerts] = useState(false)

  const reload = () => api.portal.status().then(setStatus).catch(() => {})
  const reloadBkp = () => api.backup.status().then(setBkp).catch(() => {})
  useEffect(() => {
    reload()
    api.portal.getPin().then(r => setPin(r?.pin || '')).catch(() => {})
    api.settings.get('portal_central_url').then(v => setCentralUrl(v || '')).catch(() => {})
    reloadBkp()
    api.settings.get('portal_alert_email').then(v => setAlertEmail(v || '')).catch(() => {})
    api.settings.get('portal_venta_threshold').then(v => { if (v) setVentaThreshold(v) }).catch(() => {})
    api.settings.get('portal_alerts').then(v => { try { if (v) setAlerts(a => ({ ...a, ...JSON.parse(v) })) } catch {} }).catch(() => {})
  }, [])
  const saveAlerts = async () => {
    setSavingAlerts(true)
    try {
      await api.settings.set('portal_alert_email', alertEmail.trim())
      await api.settings.set('portal_venta_threshold', String(Number(ventaThreshold) || 50000))
      await api.settings.set('portal_alerts', JSON.stringify(alerts))
      try { const pr = await api.portal.pingNow(); console.log('[portal] saveAlerts → ping:', pr); if (pr && !pr.ok && !pr.skipped) toast.error('Guardado, pero el ping al servidor falló: ' + (pr.error || '?'), { duration: 8000 }) } catch {}
      toast.success('Notificaciones guardadas')
    } catch { toast.error('No se pudo guardar') }
    finally { setSavingAlerts(false) }
  }
  const toggleAlert = (k) => setAlerts(a => ({ ...a, [k]: !a[k] }))
  const doBackupNow = async () => {
    setBkpBusy('up')
    try {
      const r = await api.backup.upload()
      if (r?.ok) { toast.success('Backup subido a la nube'); reloadBkp() }
      else toast.error(r?.error || 'No se pudo hacer el backup')
    } catch (e) { toast.error(e.message || 'Error') }
    finally { setBkpBusy('') }
  }
  const doRestore = async () => {
    if (!confirm('⚠️ Restaurar desde la nube REEMPLAZA la base de datos actual de esta PC por el último backup guardado en el servidor. Se hace una copia de seguridad de la base actual antes. La app se va a reiniciar.\n\n¿Continuar?')) return
    setBkpBusy('down')
    try {
      const r = await api.backup.download()
      if (r?.ok) toast.success('Restaurado. Reiniciando…')
      else { toast.error(r?.error || 'No se pudo restaurar'); setBkpBusy('') }
    } catch (e) { toast.error(e.message || 'Error'); setBkpBusy('') }
  }
  const copyCentral = async () => {
    if (!centralUrl) return
    try { await navigator.clipboard.writeText(centralUrl); setCopiedUrl(true); setTimeout(() => setCopiedUrl(false), 1500) } catch {}
  }
  // Si el portal está activo pero la URL del túnel todavía no llegó (tarda unos
  // segundos), reconsultamos hasta que aparezca.
  useEffect(() => {
    if (!status?.active || status?.url) return
    const id = setInterval(reload, 3000)
    return () => clearInterval(id)
  }, [status?.active, status?.url])

  const savePin = async () => {
    setSavingPin(true)
    try {
      const r = await api.portal.setPin(pin)
      if (r?.ok) {
        toast.success('PIN guardado')
        // Resultado REAL del ping al servidor central (para diagnóstico visible).
        if (r.ping?.ok) { setCentralUrl(r.ping.url || ''); toast.success('Conectado al servidor ✓ — ' + (r.ping.slug || '')) }
        else if (r.ping) toast.error('El ping al servidor NO llegó: ' + (r.ping.error || 'error desconocido'), { duration: 9000 })
        console.log('[portal] setPin → ping:', r.ping)
        reload()
        // Al guardar el PIN se dispara el ping al servidor; el enlace permanente llega
        // unos segundos después. Reconsultamos hasta que aparezca (o ~40s).
        let tries = 0
        const id = setInterval(async () => {
          tries++
          try { const v = await api.settings.get('portal_central_url'); if (v) { setCentralUrl(v); clearInterval(id) } } catch {}
          if (tries >= 13) clearInterval(id)
        }, 3000)
      } else toast.error(r?.error || 'PIN inválido')
    } finally { setSavingPin(false) }
  }

  const start = async () => {
    setWorking(true)
    try {
      const r = await api.portal.start()
      if (r?.ok) toast.success('Portal activado')
      else toast.error(r?.error || 'No se pudo activar')
    } catch (e) { toast.error(e.message || 'Error') }
    finally { setWorking(false); reload() }
  }
  const stop = async () => {
    setWorking(true)
    try { await api.portal.stop(); toast.success('Portal desactivado') }
    finally { setWorking(false); reload() }
  }
  const copy = async () => {
    if (!status?.url) return
    try { await navigator.clipboard.writeText(status.url); setCopied(true); setTimeout(() => setCopied(false), 1500) } catch {}
  }

  const active = !!status?.active
  const pinValid = /^\d{4,6}$/.test(pin)

  return (
    <div className="max-w-2xl space-y-6">
      <div>
        <h3 className="text-base font-semibold text-white flex items-center gap-2"><Globe size={16} className="text-accent" /> Portal web</h3>
        <p className="text-sm text-zinc-500 mt-1">
          Un enlace web para ver tu negocio desde el celular o la tablet, sin instalar nada.
          Muestra ventas del día, caja, stock y últimos movimientos. Es <span className="text-zinc-300">solo lectura</span>:
          desde el portal no se puede vender ni modificar nada.
        </p>
      </div>

      {/* PIN */}
      <div>
        <label className={labelCls}>PIN de acceso (4 a 6 dígitos)</label>
        <div className="flex gap-2 mt-1">
          <input className={cn(inputCls, 'max-w-[160px] font-mono tracking-widest')} value={pin} inputMode="numeric"
            onChange={e => setPin(e.target.value.replace(/\D/g, '').slice(0, 6))} placeholder="Ej: 1234" />
          <button onClick={savePin} disabled={savingPin || !pinValid}
            className="btn-primary no-drag px-4 py-2 text-sm rounded-lg disabled:opacity-50">
            {savingPin ? 'Guardando…' : 'Guardar PIN'}
          </button>
        </div>
        <p className="text-xs text-zinc-600 mt-1">Quien entre al portal necesita este PIN. Cambialo cuando quieras.</p>
      </div>

      {/* Enlace permanente (servidor central) */}
      <div className="bg-card border border-border rounded-xl p-4">
        <p className="text-white text-sm font-medium">Enlace permanente del portal</p>
        {centralUrl ? (
          <>
            <div className="mt-2 flex items-center gap-2 bg-[#0a0a0a] border border-border rounded-lg px-3 py-2">
              <Globe size={14} className="text-emerald-400 shrink-0" />
              <a href={centralUrl} target="_blank" rel="noreferrer" className="text-sm text-emerald-300 hover:underline truncate flex-1">{centralUrl}</a>
              <button onClick={copyCentral} className="no-drag text-zinc-400 hover:text-white">{copiedUrl ? <CheckCircle size={14} className="text-accent" /> : <Copy size={14} />}</button>
            </div>
            <p className="text-[11px] text-zinc-600 mt-2">Esta dirección es fija y no cambia. Compartila con quien quieras; necesita tu PIN para entrar.</p>
          </>
        ) : (
          <p className="text-xs text-zinc-500 mt-1">
            Se genera sola unos minutos después de guardar un PIN (cuando la app sincroniza con el servidor). Guardá un PIN y esperá un momento.
          </p>
        )}
      </div>

      {/* Activar / estado */}
      <div className="bg-card border border-border rounded-xl p-4 space-y-3">
        <div className="flex items-center justify-between">
          <div>
            <p className="text-white text-sm font-medium">Portal web</p>
            <p className="text-xs text-zinc-500 mt-0.5">
              {active ? 'Activo — el enlace de abajo funciona.' : 'Apagado.'}
            </p>
          </div>
          {active
            ? <button onClick={stop} disabled={working} className="no-drag text-sm px-4 py-2 rounded-lg border border-red-500/40 text-red-300 hover:bg-red-500/10 disabled:opacity-50">{working ? '…' : 'Desactivar'}</button>
            : <button onClick={start} disabled={working || !status?.hasPin} className="btn-primary no-drag px-4 py-2 text-sm rounded-lg disabled:opacity-50">{working ? 'Abriendo túnel…' : 'Activar portal'}</button>}
        </div>

        {!status?.hasPin && !active && (
          <p className="text-xs text-amber-400">Guardá un PIN antes de activar el portal.</p>
        )}

        {active && status?.url && (
          <div className="flex items-center gap-2 bg-[#0a0a0a] border border-border rounded-lg px-3 py-2">
            <Globe size={14} className="text-emerald-400 shrink-0" />
            <a href={status.url} target="_blank" rel="noreferrer" className="text-sm text-emerald-300 hover:underline truncate flex-1">{status.url}</a>
            <button onClick={copy} className="no-drag text-zinc-400 hover:text-white">{copied ? <CheckCircle size={14} className="text-accent" /> : <Copy size={14} />}</button>
          </div>
        )}

        {status?.lastError && !active && (
          <p className="text-xs text-red-400">{status.lastError}</p>
        )}
      </div>

      <div className="text-xs text-zinc-600 space-y-1 border-t border-border pt-4">
        <p>• El enlace es público pero secreto y protegido por tu PIN. Compartilo solo con quien quieras.</p>
        <p>• La dirección cambia cada vez que reiniciás el portal o la app (es normal del túnel gratuito).</p>
        <p>• La primera activación descarga un componente (~30 MB) una sola vez; puede tardar un momento.</p>
        <p>• Podés desactivarlo cuando quieras: el enlace deja de funcionar al instante.</p>
      </div>

      {/* Backup en la nube */}
      <div className="bg-card border border-border rounded-xl p-4">
        <p className="text-white text-sm font-medium">Backup en la nube</p>
        <p className="text-xs text-zinc-500 mt-0.5">
          {bkp?.lastAt
            ? <>Último backup: <span className="text-zinc-300">{formatDateTime(bkp.lastAt)}</span></>
            : 'Todavía no se hizo ningún backup en la nube.'}
        </p>
        <p className="text-[11px] text-zinc-600 mt-1">Se hace solo cada día pasadas las 3am. Se guardan los últimos 7.</p>
        <div className="flex flex-wrap gap-2 mt-3">
          <button onClick={doBackupNow} disabled={bkpBusy !== '' || !bkp?.configured}
            className="btn-primary no-drag px-4 py-2 text-sm rounded-lg disabled:opacity-50">
            {bkpBusy === 'up' ? 'Subiendo…' : 'Hacer backup ahora'}
          </button>
          <button onClick={doRestore} disabled={bkpBusy !== '' || !bkp?.configured}
            className="no-drag px-4 py-2 text-sm rounded-lg border border-red-500/40 text-red-300 hover:bg-red-500/10 disabled:opacity-50">
            {bkpBusy === 'down' ? 'Restaurando…' : 'Restaurar desde la nube'}
          </button>
        </div>
        {!bkp?.configured && <p className="text-[11px] text-amber-400 mt-2">Disponible cuando el equipo esté registrado en el servidor (guardá un PIN de portal y esperá unos minutos).</p>}
      </div>

      {/* Notificaciones por email */}
      <div className="bg-card border border-border rounded-xl p-4 space-y-3">
        <p className="text-white text-sm font-medium">Notificaciones por email</p>
        <p className="text-xs text-zinc-500">El servidor te avisa por mail cuando pasa algo importante en tu negocio.</p>
        <div>
          <label className={labelCls}>Email para las alertas</label>
          <input type="email" className={inputCls} value={alertEmail} onChange={e => setAlertEmail(e.target.value)} placeholder="tucorreo@gmail.com" />
        </div>
        <div className="max-w-[220px]">
          <label className={labelCls}>Avisar ventas mayores a $</label>
          <input type="number" min="0" className={inputCls} value={ventaThreshold} onChange={e => setVentaThreshold(e.target.value)} />
        </div>
        <div className="space-y-1.5 pt-1">
          {[
            ['offline', 'Local sin conexión por más de 2 horas'],
            ['stock0', 'Un producto se quedó sin stock'],
            ['ventaGrande', 'Venta grande (supera el monto de arriba)'],
            ['cajaCerrada', 'Resumen del día (al cierre, pasadas las 20hs)'],
          ].map(([k, label]) => (
            <label key={k} className="flex items-center gap-2 text-sm text-zinc-300">
              <input type="checkbox" checked={!!alerts[k]} onChange={() => toggleAlert(k)} className="w-4 h-4 accent-[var(--accent,#6366f1)]" />
              {label}
            </label>
          ))}
        </div>
        <button onClick={saveAlerts} disabled={savingAlerts} className="btn-primary no-drag px-5 py-2 text-sm rounded-lg disabled:opacity-50">
          {savingAlerts ? 'Guardando…' : 'Guardar notificaciones'}
        </button>
        <p className="text-[11px] text-zinc-600">Máximo un aviso por tipo por día. Requiere que el servidor tenga configurado el envío de correo.</p>
      </div>
    </div>
  )
}

// ── Multi-caja / red local ───────────────────────────────────────────────────────

function TabMultiCaja() {
  const [cfg, setCfg] = useState(null)
  const [saving, setSaving] = useState(false)
  const [needsRestart, setNeedsRestart] = useState(false)
  const [testing, setTesting] = useState(false)
  const [testResult, setTestResult] = useState(null)

  const load = useCallback(() => {
    api.multicaja.get().then(setCfg).catch(() => toast.error('No se pudo leer la configuración de red'))
  }, [])
  useEffect(() => { load() }, [load])

  if (!cfg) return <div className="text-sm text-zinc-500">Cargando…</div>

  const upd = (patch) => setCfg(c => ({ ...c, ...patch }))

  const save = async () => {
    setSaving(true)
    try {
      const next = await api.multicaja.set({
        mode: cfg.mode,
        serverIp: cfg.serverIp,
        serverPort: cfg.serverPort,
        token: cfg.token,
        numeroCaja: cfg.numeroCaja,
      })
      setCfg(next)
      setNeedsRestart(true)
      toast.success('Configuración guardada. Reiniciá la app para aplicarla.')
    } catch (e) {
      toast.error('No se pudo guardar: ' + (e?.message || e))
    } finally { setSaving(false) }
  }

  const test = async () => {
    setTesting(true); setTestResult(null)
    try {
      const r = await api.multicaja.testConnection({ ip: cfg.serverIp, port: cfg.serverPort, token: cfg.token })
      setTestResult(r)
    } catch (e) {
      setTestResult({ ok: false, error: e?.message || String(e) })
    } finally { setTesting(false) }
  }

  const regen = async () => {
    try { const t = await api.multicaja.regenToken(); upd({ token: t }); setNeedsRestart(true); toast.success('Token regenerado') }
    catch { toast.error('No se pudo regenerar el token') }
  }

  const copy = (txt) => { try { navigator.clipboard.writeText(txt); toast.success('Copiado') } catch {} }

  const modes = [
    { id: 'standalone', label: 'Standalone', desc: 'Sin red (clásico)' },
    { id: 'server',     label: 'Servidor',   desc: 'Esta PC tiene la base' },
    { id: 'client',     label: 'Cliente',    desc: 'Se conecta al servidor' },
  ]

  return (
    <div className="space-y-5 max-w-2xl">
      <div className="flex items-center gap-2">
        <Network size={18} className="text-accent" />
        <h3 className="text-base font-semibold text-white">Multi-caja / Red local</h3>
      </div>
      <p className="text-sm text-zinc-500">
        Permite que varias PC compartan la misma base en la red local. Una PC es el
        <strong className="text-zinc-300"> servidor</strong> (tiene los datos) y las demás son
        <strong className="text-zinc-300"> clientes</strong>. Los cambios se aplican al reiniciar la app.
      </p>

      {cfg.mode === 'server' && cfg.serverRunning && (
        <div className="flex items-center gap-2 px-3 py-2 bg-green-500/10 border border-green-500/30 rounded-lg text-sm text-green-400">
          <CheckCircle size={15} /> Servidor activo — Puerto {cfg.serverPort}
        </div>
      )}

      {/* Selector de modo */}
      <div className="grid grid-cols-3 gap-2">
        {modes.map(m => (
          <button key={m.id} onClick={() => { upd({ mode: m.id }); setTestResult(null) }}
            className={cn(
              'no-drag text-left p-3 rounded-xl border transition-colors',
              cfg.mode === m.id ? 'border-accent bg-accent/10' : 'border-border hover:border-zinc-600'
            )}>
            <p className={cn('text-sm font-semibold', cfg.mode === m.id ? 'text-white' : 'text-zinc-300')}>{m.label}</p>
            <p className="text-xs text-zinc-500 mt-0.5">{m.desc}</p>
          </button>
        ))}
      </div>

      {/* Config servidor */}
      {cfg.mode === 'server' && (
        <div className="space-y-4 p-4 bg-[#0a0a0a] border border-border rounded-xl">
          <div>
            <label className={labelCls}>IP de esta PC en la red (dársela a los clientes)</label>
            {cfg.localIps?.length ? cfg.localIps.map(ip => (
              <div key={ip} className="flex items-center gap-2 mb-1">
                <code className="text-sm text-accent bg-black/40 px-2 py-1 rounded">{ip}</code>
                <button onClick={() => copy(ip)} className="no-drag text-zinc-500 hover:text-white"><Copy size={13} /></button>
              </div>
            )) : <p className="text-sm text-zinc-600">No se detectó IP de red (¿sin red?).</p>}
          </div>
          <div>
            <label className={labelCls}>Puerto</label>
            <input type="number" className={inputCls + ' max-w-[140px]'} value={cfg.serverPort}
              onChange={e => upd({ serverPort: e.target.value })} />
          </div>
          <div>
            <label className={labelCls}>Token de acceso (los clientes lo ingresan)</label>
            <div className="flex items-center gap-2">
              <code className="flex-1 text-xs text-zinc-300 bg-black/40 px-2 py-1.5 rounded break-all">{cfg.token || '(se genera al guardar)'}</code>
              {cfg.token && <button onClick={() => copy(cfg.token)} className="no-drag text-zinc-500 hover:text-white"><Copy size={14} /></button>}
              <button onClick={regen} className="no-drag text-zinc-500 hover:text-white" title="Regenerar token"><RefreshCw size={14} /></button>
            </div>
          </div>
          <div>
            <label className={labelCls}>Número de esta caja</label>
            <input type="number" min="1" className={inputCls + ' max-w-[140px]'} value={cfg.numeroCaja}
              onChange={e => upd({ numeroCaja: e.target.value })} />
          </div>
        </div>
      )}

      {/* Config cliente */}
      {cfg.mode === 'client' && (
        <div className="space-y-4 p-4 bg-[#0a0a0a] border border-border rounded-xl">
          <div>
            <label className={labelCls}>IP del servidor</label>
            <input className={inputCls} placeholder="192.168.0.10" value={cfg.serverIp}
              onChange={e => { upd({ serverIp: e.target.value }); setTestResult(null) }} />
          </div>
          <div>
            <label className={labelCls}>Puerto</label>
            <input type="number" className={inputCls + ' max-w-[140px]'} value={cfg.serverPort}
              onChange={e => { upd({ serverPort: e.target.value }); setTestResult(null) }} />
          </div>
          <div>
            <label className={labelCls}>Token</label>
            <input className={inputCls} placeholder="Pegá el token del servidor" value={cfg.token}
              onChange={e => { upd({ token: e.target.value }); setTestResult(null) }} />
          </div>
          <div>
            <label className={labelCls}>Número de esta caja</label>
            <input type="number" min="1" className={inputCls + ' max-w-[140px]'} value={cfg.numeroCaja}
              onChange={e => upd({ numeroCaja: e.target.value })} />
          </div>
          <div className="flex items-center gap-3">
            <button onClick={test} disabled={testing || !cfg.serverIp}
              className="no-drag px-4 py-2 rounded-lg text-sm border border-border text-zinc-300 hover:text-white hover:border-zinc-500 transition-colors disabled:opacity-50 flex items-center gap-2">
              <Globe size={14} /> {testing ? 'Probando…' : 'Probar conexión'}
            </button>
            {testResult && (
              <span className={cn('text-sm flex items-center gap-1', testResult.ok ? 'text-green-400' : 'text-red-400')}>
                {testResult.ok ? <CheckCircle size={14} /> : <AlertCircle size={14} />}
                {testResult.ok ? `Conectado (v${testResult.version || '?'})` : (testResult.error || 'Sin conexión')}
              </span>
            )}
          </div>
        </div>
      )}

      {cfg.mode === 'standalone' && (
        <p className="text-sm text-zinc-500 p-4 bg-[#0a0a0a] border border-border rounded-xl">
          Modo standalone: la app usa su propia base local, sin red. Es el comportamiento normal.
        </p>
      )}

      <div className="flex items-center gap-3">
        <button onClick={save} disabled={saving}
          className="btn-primary no-drag px-5 py-2 rounded-lg text-sm disabled:opacity-50">
          {saving ? 'Guardando…' : 'Guardar configuración'}
        </button>
        {needsRestart && (
          <button onClick={() => api.reset.relaunch()}
            className="no-drag px-4 py-2 rounded-lg text-sm border border-accent/40 text-accent hover:bg-accent/10 transition-colors flex items-center gap-2">
            <RefreshCw size={14} /> Reiniciar ahora
          </button>
        )}
      </div>
      {needsRestart && (
        <p className="text-xs text-amber-400">⚠️ Los cambios de modo se aplican recién al reiniciar la app.</p>
      )}
    </div>
  )
}

// ── Soporte y ventas + Acerca de DELPA ──────────────────────────────────────────

function SupportAndAbout() {
  const [version, setVersion] = useState('')
  const [resetInfo, setResetInfo] = useState(null)
  useEffect(() => { api.updater.getCurrentVersion().then(v => setVersion(v)).catch(() => {}) }, [])
  useEffect(() => { api.reset.info().then(setResetInfo).catch(() => {}) }, [])
  return (
    <>
      {/* Soporte y ventas */}
      <div className="p-4 bg-accent/5 border border-accent/20 rounded-xl space-y-3">
        <p className="text-sm font-semibold text-white flex items-center gap-2">
          <MessageCircle size={15} className="text-accent" /> Soporte y ventas
        </p>
        <div className="text-sm text-zinc-400 space-y-1">
          <p>📱 {SUPPORT.phoneDisplay}</p>
          <p>📧 {SUPPORT.email}</p>
          <p>🌐 {SUPPORT.web}</p>
        </div>
        <div className="flex gap-2">
          <button onClick={() => openExternal(waLink())}
            className="btn-primary no-drag px-4 py-2 rounded-lg text-sm flex items-center gap-2">
            <MessageCircle size={15} /> WhatsApp
          </button>
          <button onClick={() => openExternal(mailtoLink())}
            className="no-drag px-4 py-2 rounded-lg text-sm border border-border text-zinc-300 hover:text-white hover:border-zinc-500 transition-colors flex items-center gap-2">
            <Mail size={15} /> Email
          </button>
        </div>
      </div>

      {/* Acerca de DELPA */}
      <div className="p-4 bg-white/[0.03] border border-border rounded-xl space-y-1.5 text-sm">
        <p className="text-white font-semibold">Acerca de DELPA</p>
        <p className="text-zinc-400">Versión {version || '—'}</p>
        <p className="text-zinc-500">Desarrollado por DELPA Gestión PRO</p>
        {resetInfo?.resetCount > 0 && (
          <>
            <p className="text-zinc-500">Último reseteo: {resetInfo.lastResetAt ? new Date(resetInfo.lastResetAt).toLocaleString('es-AR', { timeZone: 'America/Argentina/Buenos_Aires', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '—'}</p>
            <p className="text-zinc-500">Resets realizados: {resetInfo.resetCount}</p>
          </>
        )}
        <p className="text-zinc-500 flex items-center gap-1.5"><MessageCircle size={12} /> Soporte: {SUPPORT.phoneDisplay}</p>
        <p className="text-zinc-500 flex items-center gap-1.5"><Mail size={12} /> {SUPPORT.email}</p>
        <button onClick={() => openExternal(SUPPORT.webUrl)}
          className="text-zinc-500 hover:text-accent transition-colors flex items-center gap-1.5 no-drag">
          <Globe size={12} /> {SUPPORT.web}
        </button>
        <button onClick={() => openExternal(waLink())}
          className="btn-primary no-drag mt-2 px-4 py-2 rounded-lg text-sm flex items-center gap-2 w-fit">
          <MessageCircle size={15} /> Contactar por WhatsApp
        </button>
      </div>
    </>
  )
}

// ── Tab Apariencia y accesibilidad ─────────────────────────────────────────────

function TabApariencia({ username }) {
  const savedRef = useRef(readAppearance(username))
  const [size, setSize] = useState(savedRef.current.size)
  const [family, setFamily] = useState(savedRef.current.family)

  // Vista previa en tiempo real (aplica sin guardar todavía)
  useEffect(() => { applyAppearance({ size, family }) }, [size, family])
  // Si sale sin guardar, revierte a lo guardado
  useEffect(() => () => { applyAppearance(savedRef.current) }, [])

  const changed = size !== savedRef.current.size || family !== savedRef.current.family

  const handleSave = () => {
    saveAppearance(username, { size, family })
    savedRef.current = { size, family }
    toast.success('Apariencia guardada')
  }
  const handleCancel = () => {
    setSize(savedRef.current.size)
    setFamily(savedRef.current.family)
    applyAppearance(savedRef.current)
  }
  const handleReset = () => {
    setSize(DEFAULT_APPEARANCE.size)
    setFamily(DEFAULT_APPEARANCE.family)
  }

  return (
    <div className="max-w-xl space-y-6">
      <h2 className="text-lg font-semibold text-white flex items-center gap-2">
        <Eye size={18} className="text-accent" /> Apariencia y accesibilidad
      </h2>
      <p className="text-sm text-zinc-400 -mt-3">
        Ajustá cómo se ve el texto del sistema. Se guarda para tu usuario en esta computadora.
      </p>

      {/* Tamaño de texto */}
      <div className="space-y-2">
        <label className="text-xs text-zinc-500 uppercase tracking-wider">Tamaño de texto</label>
        <div className="grid grid-cols-4 gap-2">
          {Object.entries(FONT_SIZES).map(([key, { label }]) => (
            <button key={key} onClick={() => setSize(key)}
              className={cn('px-3 py-2 rounded-lg border text-sm transition-colors no-drag',
                size === key ? 'border-accent bg-accent/10 text-accent font-semibold'
                             : 'border-border text-zinc-400 hover:text-white hover:border-zinc-500')}>
              {label}
            </button>
          ))}
        </div>
      </div>

      {/* Tipo de letra */}
      <div className="space-y-2">
        <label className="text-xs text-zinc-500 uppercase tracking-wider">Tipo de letra</label>
        <div className="space-y-2">
          {Object.entries(FONT_FAMILIES).map(([key, { label, stack }]) => (
            <button key={key} onClick={() => setFamily(key)}
              className={cn('w-full flex items-center gap-3 px-3 py-2.5 rounded-lg border text-left transition-colors no-drag',
                family === key ? 'border-accent bg-accent/10' : 'border-border hover:border-zinc-500')}>
              <span className={cn('w-4 h-4 rounded-full border-2 shrink-0 flex items-center justify-center',
                family === key ? 'border-accent' : 'border-zinc-600')}>
                {family === key && <span className="w-2 h-2 rounded-full bg-accent" />}
              </span>
              <span className={cn('text-sm', family === key ? 'text-white' : 'text-zinc-300')} style={{ fontFamily: stack }}>
                {label}
              </span>
            </button>
          ))}
        </div>
      </div>

      {/* Vista previa */}
      <div className="space-y-2">
        <label className="text-xs text-zinc-500 uppercase tracking-wider">Vista previa</label>
        <div className="rounded-xl border border-border bg-[#0a0a0a] p-4 space-y-1"
          style={{ fontFamily: FONT_FAMILIES[family]?.stack, fontSize: FONT_SIZES[size]?.px }}>
          <p className="text-white font-semibold">Jean Clásico T.38 — $45.000</p>
          <p className="text-zinc-400">Stock disponible: 5 unidades</p>
          <p className="text-green-400">Venta registrada correctamente</p>
        </div>
        <p className="text-[11px] text-zinc-600">
          El cambio de tamaño se aplica a toda la app en el momento. Algunos textos muy chicos (etiquetas mínimas) pueden no escalar.
        </p>
      </div>

      {/* Acciones */}
      <div className="flex items-center justify-between pt-1">
        <button onClick={handleReset}
          className="flex items-center gap-1.5 text-xs text-zinc-400 hover:text-white transition-colors no-drag">
          <RefreshCw size={13} /> Restablecer valores predeterminados
        </button>
        <div className="flex items-center gap-2">
          {changed && (
            <button onClick={handleCancel}
              className="px-4 py-2 rounded-lg border border-border text-sm text-zinc-300 hover:text-white hover:border-zinc-500 transition-colors no-drag">
              Cancelar
            </button>
          )}
          <button onClick={handleSave} disabled={!changed}
            className="flex items-center gap-1.5 px-4 py-2 rounded-lg text-sm font-semibold bg-accent hover:bg-accent-hover text-white disabled:opacity-40 disabled:cursor-not-allowed transition-colors no-drag">
            <CheckCircle size={14} /> Guardar
          </button>
        </div>
      </div>
    </div>
  )
}

// ── Tab Actualizaciones ────────────────────────────────────────────────────────

function TabAyuda() {
  const [tips, setTips] = useState(true)

  useEffect(() => {
    api.settings.get('tooltips_enabled').then((v) => setTips(v !== '0')).catch(() => {})
  }, [])

  const toggleTips = async () => {
    const next = !tips
    setTips(next)
    try { await api.settings.set('tooltips_enabled', next ? '1' : '0') } catch {}
    window.dispatchEvent(new CustomEvent('tooltips:changed', { detail: next }))
  }

  const verTour = () => window.dispatchEvent(new CustomEvent('tour:start'))

  const reiniciar = async () => {
    if (!window.confirm('¿Reiniciar el tutorial desde cero? Se volverá a mostrar el recorrido guiado y el checklist de configuración.')) return
    try {
      await Promise.all([
        api.settings.set('tour_completed', '0'),
        api.settings.set('tour_skipped', '0'),
        api.settings.set('onboarding_completed', '0'),
        api.onboarding.reset(),
      ])
      window.dispatchEvent(new CustomEvent('onboarding:open'))
      toast.success('Tutorial reiniciado. Se mostrará de nuevo el recorrido y el checklist.')
    } catch { toast.error('No se pudo reiniciar el tutorial') }
  }

  return (
    <div className="max-w-xl space-y-5">
      <div>
        <h2 className="text-lg font-semibold text-white flex items-center gap-2"><GraduationCap size={18} className="text-accent" /> Tutorial y ayuda</h2>
        <p className="text-sm text-zinc-500 mt-0.5">Recorrido guiado, tooltips y reinicio del tutorial.</p>
      </div>

      <div className="flex items-center justify-between rounded-xl border border-border bg-[#0a0a0a] p-4">
        <div>
          <p className="text-sm text-white font-medium">Mostrar tooltips de ayuda</p>
          <p className="text-xs text-zinc-500 mt-0.5">Muestra explicaciones al pasar el mouse sobre botones e íconos clave.</p>
        </div>
        <button onClick={toggleTips}
          className={cn('relative w-11 h-6 rounded-full transition-colors no-drag shrink-0', tips ? 'bg-accent' : 'bg-zinc-700')}>
          <span className={cn('absolute top-0.5 w-5 h-5 bg-white rounded-full transition-transform', tips ? 'translate-x-5' : 'translate-x-0.5')} />
        </button>
      </div>

      <div className="rounded-xl border border-border bg-[#0a0a0a] p-4 space-y-3">
        <div>
          <p className="text-sm text-white font-medium">Recorrido guiado</p>
          <p className="text-xs text-zinc-500 mt-0.5">Volvé a ver el tour completo del sistema cuando quieras.</p>
        </div>
        <button onClick={verTour} className="inline-flex items-center gap-2 rounded-lg bg-accent px-4 py-2 text-sm font-semibold text-white hover:bg-accent-hover no-drag">
          <GraduationCap size={16} /> Ver tour completo
        </button>
      </div>

      <div className="rounded-xl border border-amber-500/30 bg-amber-500/5 p-4 space-y-3">
        <div>
          <p className="text-sm text-white font-medium">Reiniciar tutorial desde cero</p>
          <p className="text-xs text-zinc-500 mt-0.5">Vuelve a mostrar el recorrido guiado y el checklist de configuración. Útil cuando cambia de vendedora o quiere repasar.</p>
        </div>
        <button onClick={reiniciar} className="inline-flex items-center gap-2 rounded-lg border border-amber-500/40 px-4 py-2 text-sm font-semibold text-amber-400 hover:bg-amber-500/10 no-drag">
          <RefreshCw size={15} /> Reiniciar tutorial
        </button>
      </div>
    </div>
  )
}

// ── Tab Datos y reseteo (Zona de peligro) ────────────────────────────────────────

function TabReseteo() {
  const [info, setInfo] = useState(null)
  const [open, setOpen] = useState(false)
  const [step, setStep] = useState(1)            // 1 checklist · 2 texto · 3 confirmar · 4 borrando · 5 éxito
  const [selected, setSelected] = useState({})
  const [confirmText, setConfirmText] = useState('')
  const [busy, setBusy] = useState(false)
  const [progressIdx, setProgressIdx] = useState(0)
  const [error, setError] = useState('')
  const [doneLabels, setDoneLabels] = useState([])
  const [countdown, setCountdown] = useState(3)
  // Flujo "Borrar TODO" (factory reset)
  const [facOpen, setFacOpen] = useState(false)
  const [facText, setFacText] = useState('')
  const [facBusy, setFacBusy] = useState(false)
  const [facError, setFacError] = useState('')
  const [facDone, setFacDone] = useState(false)

  const load = () => api.reset.info().then(setInfo).catch(() => {})
  useEffect(() => { load() }, [])

  const items = info?.items || []
  const selectedKeys = items.filter(it => selected[it.key]).map(it => it.key)
  const selectedLabels = items.filter(it => selected[it.key]).map(it => it.label)

  const openModal = () => {
    const all = {}
    for (const it of items) all[it.key] = true
    setSelected(all); setConfirmText(''); setError(''); setStep(1); setOpen(true)
  }
  const close = () => { if (!busy) { setOpen(false); setStep(1) } }

  const setAll = (val) => {
    const next = {}
    for (const it of items) next[it.key] = val
    setSelected(next)
  }

  // Mensajes de progreso (paso 4)
  const progressMsgs = [
    ...(info?.driveConnected ? ['📦 Guardando backup en Drive antes de borrar...'] : []),
    ...selectedLabels.map(l => `🗑️ Borrando ${l.toLowerCase()}...`),
  ]

  const execute = async () => {
    setBusy(true); setError(''); setProgressIdx(0); setStep(4)
    // Animación de progreso mientras corre la transacción (que es atómica)
    let i = 0
    const timer = setInterval(() => {
      i = Math.min(i + 1, Math.max(0, progressMsgs.length - 1))
      setProgressIdx(i)
    }, 450)
    try {
      const res = await api.reset.execute(selectedKeys)
      clearInterval(timer)
      if (!res?.ok) {
        setBusy(false)
        setError(res?.error || 'No se pudo completar el reseteo')
        setStep(1)
        toast.error(res?.error || 'No se pudo completar el reseteo')
        return
      }
      setDoneLabels(res.deleted || selectedLabels)
      setBusy(false)
      setStep(5)
    } catch (e) {
      clearInterval(timer)
      setBusy(false)
      setError(e.message || 'Error inesperado')
      setStep(1)
      toast.error(e.message || 'Error inesperado')
    }
  }

  // ── Borrar TODO (factory reset) ──
  const FAC_PHRASE = 'BORRAR TODO'
  const runFactory = async () => {
    if (facText.trim().toUpperCase() !== FAC_PHRASE) {
      setFacError(`Escribí "${FAC_PHRASE}" para confirmar`)
      return
    }
    setFacBusy(true); setFacError('')
    try {
      const res = await api.reset.factory()
      if (!res?.ok) {
        setFacBusy(false)
        setFacError(res?.error || 'No se pudo completar el borrado total')
        toast.error(res?.error || 'No se pudo completar el borrado total')
        return
      }
      // Limpiar preferencias locales de esta PC (tema, tamaño de texto, carrito).
      try { localStorage.clear() } catch {}
      setFacDone(true)
      // Reinicio: la app vuelve como recién instalada.
      setTimeout(() => { api.reset.relaunch().catch(() => {}) }, 2500)
    } catch (e) {
      setFacBusy(false)
      setFacError(e.message || 'Error inesperado')
      toast.error(e.message || 'Error inesperado')
    }
  }

  // Countdown de reinicio en el paso de éxito
  useEffect(() => {
    if (step !== 5) return
    setCountdown(3)
    const iv = setInterval(() => {
      setCountdown(c => {
        if (c <= 1) {
          clearInterval(iv)
          api.reset.relaunch().catch(() => {})
          return 0
        }
        return c - 1
      })
    }, 1000)
    return () => clearInterval(iv)
  }, [step])

  return (
    <div className="max-w-xl space-y-5">
      <div>
        <h2 className="text-lg font-semibold text-white flex items-center gap-2"><AlertCircle size={18} className="text-red-400" /> Datos y reseteo</h2>
        <p className="text-sm text-zinc-500 mt-0.5">Borrá los datos de prueba y dejá el sistema limpio para empezar a trabajar.</p>
      </div>

      {/* Zona de peligro */}
      <div className="rounded-xl border border-red-500/30 bg-red-500/[0.04] p-5 space-y-3">
        <p className="text-sm font-semibold text-red-300 flex items-center gap-2">
          <AlertCircle size={15} /> ZONA DE PELIGRO
        </p>
        <div>
          <p className="text-sm text-white font-medium flex items-center gap-2"><Trash2 size={15} className="text-red-400" /> Resetear sistema</p>
          <p className="text-xs text-zinc-400 mt-1 leading-relaxed">
            Borra los datos que selecciones (productos, ventas, clientes, caja, etc).
            La configuración (email, AFIP, Mercado Pago, Drive, licencia, nombre del negocio y usuarios) <span className="text-zinc-300">nunca se toca</span>.
          </p>
        </div>
        {info?.resetCount > 0 && (
          <p className="text-xs text-zinc-500">
            Último reseteo: {info.lastResetAt ? new Date(info.lastResetAt).toLocaleString('es-AR', { timeZone: 'America/Argentina/Buenos_Aires', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '—'} · Resets realizados: {info.resetCount}
          </p>
        )}
        <div className="flex justify-end">
          <button onClick={openModal}
            className="inline-flex items-center gap-2 rounded-lg bg-red-500/90 hover:bg-red-500 px-4 py-2 text-sm font-semibold text-white no-drag">
            <Trash2 size={15} /> Resetear →
          </button>
        </div>
      </div>

      {/* Borrar TODO (factory reset) */}
      <div className="rounded-xl border border-red-500/40 bg-red-500/[0.06] p-5 space-y-3">
        <div>
          <p className="text-sm text-white font-medium flex items-center gap-2"><Trash2 size={15} className="text-red-400" /> Borrar TODO (dejar como recién instalada)</p>
          <p className="text-xs text-zinc-400 mt-1 leading-relaxed">
            Borra <span className="text-red-300 font-semibold">absolutamente todo</span>: datos, configuración del negocio, AFIP/ARCA,
            emails, medios de pago y recargos, red de locales, licencia y usuarios. La app vuelve al estado de instalación nueva.
            Esta acción <span className="text-zinc-300">no se puede deshacer</span>{info?.driveConnected ? ' (se guarda un backup en Drive antes de borrar)' : ''}.
          </p>
        </div>
        <div className="flex justify-end">
          <button onClick={() => { setFacOpen(true); setFacText(''); setFacError(''); setFacDone(false) }}
            className="inline-flex items-center gap-2 rounded-lg border border-red-500 bg-transparent hover:bg-red-500/10 px-4 py-2 text-sm font-semibold text-red-300 no-drag">
            <Trash2 size={15} /> Borrar todo →
          </button>
        </div>
      </div>

      {/* ── Modal Borrar TODO ── */}
      {facOpen && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/70 p-4" onClick={() => { if (!facBusy && !facDone) setFacOpen(false) }}>
          <div className="w-full max-w-lg rounded-2xl border border-red-500/40 bg-[#0f0f0f] shadow-2xl p-5 space-y-4" onClick={e => e.stopPropagation()}>
            {facDone ? (
              <div className="text-center py-4 space-y-2">
                <p className="text-lg font-semibold text-white">Borrado completo ✅</p>
                <p className="text-sm text-zinc-400">La app se reinicia y queda como recién instalada…</p>
              </div>
            ) : (
              <>
                <div>
                  <p className="text-base font-semibold text-red-300 flex items-center gap-2"><AlertCircle size={18} /> Borrar TODO</p>
                  <p className="text-sm text-zinc-400 mt-2 leading-relaxed">
                    Se van a eliminar <span className="text-white font-medium">todos los datos y toda la configuración</span>:
                    ventas, productos, clientes, caja, gastos, señas, proveedores, informes, <span className="text-white">nombre y datos del negocio, AFIP/ARCA, emails, medios de pago y recargos, red de locales, licencia y usuarios</span>.
                    La app vuelve al estado de instalación nueva y tendrás que configurarla de cero.
                  </p>
                </div>
                <div>
                  <label className="text-xs text-zinc-500">Escribí <span className="text-red-300 font-semibold">BORRAR TODO</span> para confirmar</label>
                  <input value={facText} onChange={e => setFacText(e.target.value)} disabled={facBusy}
                    placeholder="BORRAR TODO"
                    className="mt-1 w-full bg-[#0a0a0a] border border-border rounded-lg px-3 py-2 text-sm text-white no-drag" />
                </div>
                {facError && <p className="text-sm text-red-400">{facError}</p>}
                <div className="flex justify-end gap-2 pt-1">
                  <button onClick={() => setFacOpen(false)} disabled={facBusy}
                    className="px-4 py-2 text-sm text-zinc-400 hover:text-white rounded-lg no-drag disabled:opacity-50">Cancelar</button>
                  <button onClick={runFactory} disabled={facBusy || facText.trim().toUpperCase() !== FAC_PHRASE}
                    className="inline-flex items-center gap-2 rounded-lg bg-red-500/90 hover:bg-red-500 px-4 py-2 text-sm font-semibold text-white no-drag disabled:opacity-40">
                    <Trash2 size={15} /> {facBusy ? 'Borrando todo…' : 'Borrar todo'}
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {/* ── Modal de 3 pasos ── */}
      {open && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/70 p-4" onClick={close}>
          <div className="w-full max-w-lg rounded-2xl border border-border bg-[#0f0f0f] shadow-2xl" onClick={e => e.stopPropagation()}>

            {/* PASO 1 — Checklist */}
            {step === 1 && (
              <div className="p-5 space-y-4">
                <div className="flex items-center justify-between">
                  <h3 className="text-base font-semibold text-white flex items-center gap-2"><Trash2 size={17} className="text-red-400" /> ¿Qué querés borrar?</h3>
                  <button onClick={close} className="text-zinc-500 hover:text-white no-drag"><X size={18} /></button>
                </div>

                <div className="flex gap-2">
                  <button onClick={() => setAll(true)} className="text-xs px-2.5 py-1 rounded-md border border-border text-zinc-300 hover:text-white hover:border-zinc-500 no-drag flex items-center gap-1"><CheckCircle size={12} /> Seleccionar todo</button>
                  <button onClick={() => setAll(false)} className="text-xs px-2.5 py-1 rounded-md border border-border text-zinc-300 hover:text-white hover:border-zinc-500 no-drag flex items-center gap-1"><X size={12} /> Deseleccionar todo</button>
                </div>

                <div className="max-h-[46vh] overflow-y-auto space-y-1 pr-1">
                  {items.map(it => (
                    <label key={it.key} className="flex items-center gap-2.5 rounded-lg px-3 py-2 cursor-pointer hover:bg-white/[0.03] no-drag">
                      <input type="checkbox" checked={!!selected[it.key]}
                        onChange={e => setSelected(s => ({ ...s, [it.key]: e.target.checked }))}
                        className="accent-red-500 w-4 h-4" />
                      <span className="text-sm text-zinc-200">{it.label}</span>
                    </label>
                  ))}
                </div>

                <div className="rounded-lg bg-white/[0.03] border border-border p-3 text-xs text-zinc-400 leading-relaxed">
                  ⚙️ La configuración del sistema nunca se borra (email, AFIP, Mercado Pago, Drive, licencia, nombre del negocio y usuarios).
                  {info?.driveConnected && <span className="block mt-1 text-emerald-400/90">📦 Google Drive conectado: se hará un backup automático antes de borrar.</span>}
                </div>

                <div className="flex justify-end gap-2 pt-1">
                  <button onClick={close} className="px-4 py-2 rounded-lg text-sm border border-border text-zinc-300 hover:text-white no-drag">Cancelar</button>
                  <button onClick={() => { setConfirmText(''); setStep(2) }} disabled={selectedKeys.length === 0}
                    className="px-4 py-2 rounded-lg text-sm font-semibold bg-red-500/90 hover:bg-red-500 text-white disabled:opacity-40 disabled:cursor-not-allowed no-drag">
                    Continuar →
                  </button>
                </div>
              </div>
            )}

            {/* PASO 2 — Escribir BORRAR */}
            {step === 2 && (
              <div className="p-5 space-y-4">
                <div className="flex items-center justify-between">
                  <h3 className="text-base font-semibold text-white flex items-center gap-2"><AlertCircle size={17} className="text-red-400" /> Confirmá lo que se va a borrar</h3>
                  <button onClick={close} className="text-zinc-500 hover:text-white no-drag"><X size={18} /></button>
                </div>

                <div className="rounded-lg border border-red-500/30 bg-red-500/[0.04] p-3 max-h-[38vh] overflow-y-auto">
                  <ul className="text-sm text-zinc-200 space-y-1">
                    {selectedLabels.map(l => (
                      <li key={l} className="flex items-center gap-2"><Trash2 size={12} className="text-red-400 shrink-0" /> {l}</li>
                    ))}
                  </ul>
                </div>

                <div>
                  <p className="text-sm text-zinc-300 mb-1.5">Para confirmar, escribí la palabra <span className="font-bold text-red-400 tracking-wider">BORRAR</span> en el campo:</p>
                  <input autoFocus value={confirmText} onChange={e => setConfirmText(e.target.value)}
                    placeholder="BORRAR"
                    className={`${inputCls} tracking-widest`} />
                </div>

                <div className="flex justify-between gap-2 pt-1">
                  <button onClick={() => setStep(1)} className="px-4 py-2 rounded-lg text-sm border border-border text-zinc-300 hover:text-white no-drag">← Volver</button>
                  <div className="flex gap-2">
                    <button onClick={close} className="px-4 py-2 rounded-lg text-sm border border-border text-zinc-300 hover:text-white no-drag">Cancelar</button>
                    <button onClick={() => setStep(3)} disabled={confirmText !== 'BORRAR'}
                      className="px-4 py-2 rounded-lg text-sm font-semibold bg-red-500/90 hover:bg-red-500 text-white disabled:opacity-40 disabled:cursor-not-allowed no-drag">
                      Confirmar borrado
                    </button>
                  </div>
                </div>
              </div>
            )}

            {/* PASO 3 — Última confirmación */}
            {step === 3 && (
              <div className="p-6 space-y-5 text-center">
                <div className="mx-auto w-12 h-12 rounded-full bg-red-500/15 flex items-center justify-center">
                  <AlertCircle size={26} className="text-red-400" />
                </div>
                <div>
                  <h3 className="text-lg font-semibold text-white">¿Estás absolutamente segura?</h3>
                  <p className="text-sm text-zinc-400 mt-1">Esta acción es <span className="text-red-400 font-semibold">IRREVERSIBLE</span>. Se borrarán {selectedKeys.length} {selectedKeys.length === 1 ? 'categoría de datos' : 'categorías de datos'}.</p>
                </div>
                <div className="flex justify-center gap-2">
                  <button onClick={close} className="px-4 py-2 rounded-lg text-sm border border-border text-zinc-300 hover:text-white no-drag">No, cancelar</button>
                  <button onClick={execute} className="px-4 py-2 rounded-lg text-sm font-semibold bg-red-600 hover:bg-red-500 text-white no-drag">Sí, borrar definitivamente</button>
                </div>
              </div>
            )}

            {/* PASO 4 — Borrando */}
            {step === 4 && (
              <div className="p-6 space-y-4">
                <h3 className="text-base font-semibold text-white flex items-center gap-2">
                  <RefreshCw size={16} className="text-red-400 animate-spin" /> Reseteando el sistema...
                </h3>
                <div className="space-y-1.5">
                  {progressMsgs.map((m, i) => (
                    <div key={i} className={cn('flex items-center gap-2 text-sm transition-colors',
                      i < progressIdx ? 'text-emerald-400' : i === progressIdx ? 'text-white' : 'text-zinc-600')}>
                      {i < progressIdx
                        ? <CheckCircle size={13} className="shrink-0" />
                        : i === progressIdx
                          ? <RefreshCw size={13} className="shrink-0 animate-spin" />
                          : <span className="w-[13px] shrink-0" />}
                      {m}
                    </div>
                  ))}
                </div>
                <p className="text-xs text-zinc-500">No cierres la aplicación.</p>
              </div>
            )}

            {/* PASO 5 — Éxito + countdown */}
            {step === 5 && (
              <div className="p-6 space-y-4 text-center">
                <div className="mx-auto w-12 h-12 rounded-full bg-emerald-500/15 flex items-center justify-center">
                  <CheckCircle size={26} className="text-emerald-400" />
                </div>
                <h3 className="text-lg font-semibold text-white">Reseteo completado</h3>
                <div className="rounded-lg border border-border bg-white/[0.03] p-3 text-left max-h-[32vh] overflow-y-auto">
                  <p className="text-xs text-zinc-500 mb-1.5">Se borraron:</p>
                  <ul className="text-sm text-zinc-200 space-y-1">
                    {doneLabels.map(l => (
                      <li key={l} className="flex items-center gap-2"><CheckCircle size={12} className="text-emerald-400 shrink-0" /> {l}</li>
                    ))}
                  </ul>
                </div>
                <p className="text-sm text-zinc-400">La aplicación se va a reiniciar en <span className="text-white font-semibold">{countdown}</span>...</p>
              </div>
            )}

          </div>
        </div>
      )}
    </div>
  )
}

function TabActualizaciones({ inputCls }) {
  const [currentVersion, setCurrentVersion] = useState('...')
  const [checking,  setChecking]  = useState(false)
  const [result,    setResult]    = useState(null)      // resultado de checkManual
  const [downloading, setDownloading] = useState(false)

  useEffect(() => {
    api.updater.getCurrentVersion().then(v => setCurrentVersion(v)).catch(() => {})
  }, [])

  const checkNow = async () => {
    setChecking(true)
    setResult(null)
    try {
      const res = await api.updater.checkManual()
      setResult(res)
    } catch (e) {
      setResult({ ok: false, error: e.message || 'Error desconocido', currentVersion })
    } finally {
      setChecking(false)
    }
  }

  const doDownload = async () => {
    setDownloading(true)
    try {
      const r = await api.updater.downloadAndInstall()
      if (!r?.ok) toast.error(r?.error || 'Error al iniciar descarga')
      else toast.success('Descargando actualización...')
    } catch (e) {
      toast.error(e.message || 'Error')
    } finally {
      setDownloading(false) }
  }

  const openGitHub = () => {
    if (result?.releaseUrl) api.updater.openReleasePage(result.releaseUrl)
  }

  // Escuchar progreso de descarga del auto-updater
  const [downloadPct, setDownloadPct] = useState(null)
  useEffect(() => {
    const unsubProg = window.electron.on('updater:progress', ({ percent }) => setDownloadPct(Math.round(percent)))
    const unsubStat = window.electron.on('updater:status', ({ type }) => {
      if (type === 'downloaded') setDownloadPct(100)
    })
    return () => { unsubProg(); unsubStat() }
  }, [])

  return (
    <div className="max-w-md space-y-5">
      <div>
        <h3 className="text-sm font-semibold text-white mb-1 flex items-center gap-2">
          <ArrowUpCircle size={15} className="text-accent" />
          Actualizaciones de DELPA
        </h3>
        <p className="text-xs text-zinc-500">
          Verificá si hay una nueva versión disponible y actualizá desde acá.
        </p>
      </div>

      {/* Versión actual */}
      <div className="p-4 bg-surface border border-border rounded-xl flex items-center justify-between">
        <div>
          <p className="text-xs text-zinc-500 mb-0.5">Versión instalada</p>
          <p className="text-lg font-bold text-white font-mono">v{currentVersion}</p>
        </div>
        <button
          onClick={checkNow}
          disabled={checking}
          className="no-drag flex items-center gap-2 px-4 py-2 text-sm border border-border rounded-lg text-zinc-300 hover:text-white hover:border-accent transition-colors disabled:opacity-50"
        >
          <RefreshCw size={13} className={checking ? 'animate-spin' : ''} />
          {checking ? 'Buscando...' : 'Buscar actualizaciones'}
        </button>
      </div>

      {/* Resultado de la verificación */}
      {result && (
        <div className={cn('p-4 rounded-xl border space-y-3', result.ok
          ? result.updateAvailable
            ? 'bg-accent/5 border-accent/30'
            : 'bg-green-500/5 border-green-500/20'
          : 'bg-red-500/5 border-red-500/20'
        )}>
          {!result.ok ? (
            <div className="flex items-center gap-2">
              <AlertCircle size={15} className="text-red-400 shrink-0" />
              <div>
                <p className="text-sm font-medium text-red-300">No se pudo verificar</p>
                <p className="text-xs text-red-500 mt-0.5">{result.error}</p>
              </div>
            </div>
          ) : result.updateAvailable ? (
            <>
              <div className="flex items-center gap-2">
                <ArrowUpCircle size={15} className="text-accent shrink-0" />
                <div>
                  <p className="text-sm font-medium text-white">
                    Nueva versión disponible: <span className="text-accent font-bold">v{result.latestVersion}</span>
                  </p>
                  {result.publishedAt && (
                    <p className="text-xs text-zinc-500 mt-0.5">
                      Publicada: {new Date(result.publishedAt).toLocaleDateString('es-AR')}
                    </p>
                  )}
                </div>
              </div>

              {/* Notas de la versión */}
              {result.releaseBody && (
                <div className="bg-black/20 rounded-lg p-3 max-h-40 overflow-y-auto">
                  <p className="text-[10px] text-zinc-500 uppercase tracking-wider mb-2">Novedades</p>
                  <pre className="text-xs text-zinc-300 whitespace-pre-wrap font-sans leading-relaxed">
                    {result.releaseBody.slice(0, 800)}{result.releaseBody.length > 800 ? '...' : ''}
                  </pre>
                </div>
              )}

              {/* Barra de progreso de descarga */}
              {downloadPct !== null && (
                <div>
                  <div className="flex justify-between text-xs text-zinc-400 mb-1">
                    <span>Descargando...</span>
                    <span>{downloadPct}%</span>
                  </div>
                  <div className="h-1.5 bg-zinc-800 rounded-full overflow-hidden">
                    <div className="h-full bg-accent rounded-full transition-all" style={{ width: `${downloadPct}%` }} />
                  </div>
                </div>
              )}

              <div className="flex gap-2">
                <button
                  onClick={doDownload}
                  disabled={downloading || downloadPct !== null}
                  className="no-drag flex-1 btn-primary flex items-center justify-center gap-2 py-2 text-sm rounded-lg disabled:opacity-50"
                >
                  <Download size={14} />
                  {downloadPct !== null ? `Descargando ${downloadPct}%...` : downloading ? 'Iniciando...' : 'Actualizar ahora'}
                </button>
                <button
                  onClick={openGitHub}
                  className="no-drag flex items-center gap-1.5 px-3 py-2 text-sm border border-border rounded-lg text-zinc-400 hover:text-white transition-colors"
                >
                  <ExternalLink size={13} /> Ver en GitHub
                </button>
              </div>
            </>
          ) : (
            <div className="flex items-center gap-2">
              <CheckCircle size={15} className="text-green-400 shrink-0" />
              <div>
                <p className="text-sm font-medium text-green-300">DELPA está actualizado</p>
                <p className="text-xs text-zinc-500 mt-0.5">v{result.currentVersion} es la versión más reciente</p>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Info */}
      <div className="p-3 bg-white/[0.02] border border-border rounded-xl text-xs text-zinc-600 space-y-1">
        <p>Las actualizaciones se descargan automáticamente al iniciar DELPA cuando hay conexión a internet.</p>
        <p>Si la descarga automática no funciona, usá el botón <span className="text-zinc-400">"Actualizar ahora"</span> de arriba.</p>
      </div>
    </div>
  )
}
