import { useState, useRef, useCallback, useEffect } from 'react'
import { motion, AnimatePresence } from 'framer-motion'
import { useNavigate } from 'react-router-dom'
import { toast } from 'sonner'
import {
  Search, Plus, Minus, Trash2, ShoppingCart, User, Printer,
  CheckCircle, X, CreditCard, Banknote, Smartphone, Receipt, ChevronDown,
  AlertTriangle, Wallet, Eye, Gift, ShieldCheck, FileText, Mail, MessageCircle, Store, Download, RefreshCw,
  ArrowLeftRight, RotateCcw, QrCode, Clock, Loader2, Tag, Ruler, Pause, Play,
} from 'lucide-react'
import { api } from '@/lib/api'
import { rubroHasSizes } from '@/lib/rubros'
import { formatCurrency, formatDateTime, debounce, cn } from '@/lib/utils'
import { useAuth } from '@/context/AuthContext'
import Pagination from '@/components/shared/Pagination'
import HelpTip from '@/components/Tooltip'
import { TOOLTIPS } from '@/lib/tourSteps'
import SkeletonTable from '@/components/shared/SkeletonLoader'
import EmptyState from '@/components/shared/EmptyState'
import Modal from '@/components/shared/Modal'

const BASE_PAYMENT_METHODS = [
  { id: 'Efectivo',           icon: Banknote,    color: 'text-green-400' },
  { id: 'Transferencia',      icon: CreditCard,  color: 'text-blue-400' },
  { id: 'Mercado Pago',       icon: Smartphone,  color: 'text-indigo-400' },
  { id: 'Mercado Pago QR',    icon: QrCode,      color: 'text-blue-400' },
  { id: 'Tarjeta Crédito',    icon: CreditCard,  color: 'text-amber-400' },
  { id: 'Tarjeta Débito',     icon: CreditCard,  color: 'text-orange-400' },
  { id: 'Cuenta Corriente',   icon: Receipt,     color: 'text-purple-400' },
]

function playBeep(type = 'success') {
  try {
    const ctx = new (window.AudioContext || window.webkitAudioContext)()
    const osc = ctx.createOscillator()
    const gain = ctx.createGain()
    osc.connect(gain); gain.connect(ctx.destination)
    if (type === 'error') {
      osc.type = 'square'; osc.frequency.value = 220
      gain.gain.setValueAtTime(0.25, ctx.currentTime)
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.5)
      osc.start(ctx.currentTime); osc.stop(ctx.currentTime + 0.5)
    } else {
      osc.type = 'sine'; osc.frequency.value = 880
      gain.gain.setValueAtTime(0.3, ctx.currentTime)
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.2)
      osc.start(ctx.currentTime); osc.stop(ctx.currentTime + 0.2)
    }
  } catch {}
}

const INSTALLMENT_OPTIONS = [1, 3, 6, 12, 18, 24]
const VOUCHER_TYPES_RI = [
  { id: 'ticket',    label: 'Ticket' },
  { id: 'factura_a', label: 'Factura A' },
  { id: 'factura_b', label: 'Factura B' },
]
const VOUCHER_TYPES_MONO = [
  { id: 'ticket',    label: 'Ticket' },
  { id: 'factura_c', label: 'Factura C' },
]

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

function getSurchargeKey(paymentMethod, installments) {
  if (paymentMethod === 'Tarjeta Crédito') return `Tarjeta Crédito ${installments} cuota${installments > 1 ? 's' : ''}`
  return paymentMethod
}

// Pie con datos de contacto del negocio (solo campos completos) para tickets/comprobantes
function bizContactFooterHtml(biz = {}) {
  const lines = []
  if (biz.business_instagram) lines.push(`📱 Instagram: @${String(biz.business_instagram).replace(/^@/, '')}`)
  if (biz.business_facebook)  lines.push(`📘 Facebook: ${biz.business_facebook}`)
  if (biz.business_whatsapp)  lines.push(`💬 WhatsApp: ${biz.business_whatsapp}`)
  if (biz.business_website)   lines.push(`🌐 ${biz.business_website}`)
  if (biz.business_hours)     lines.push(`🕐 Horario: ${biz.business_hours}`)
  if (!lines.length) return ''
  return `<div class="divider"></div>${lines.map(l => `<p class="center" style="font-size:11px;margin:2px 0">${l}</p>`).join('')}`
}

// Rubros sin talle (Bazar/Kiosco/Accesorios/Otros) usan el talle 'Único': no se muestra
// en tickets ni en el carrito (igual criterio que 'N/A').
function hasRealSize(size) {
  return !!size && size !== 'Único' && size !== 'N/A'
}

// ── Listas de precios (v1.41.0) ──
// Cada cliente tiene una lista (publico/mayorista/distribuidor). El precio se toma de la
// lista; si esa lista está en 0 (producto viejo sin precio cargado), cae a público.
const PRICE_LIST_LABEL = { publico: 'Público', mayorista: 'Mayorista', distribuidor: 'Distribuidor' }
function priceForList(prices, list) {
  const pub = Number(prices?.publico) || 0
  if (list === 'mayorista')     { const v = Number(prices?.mayorista)     || 0; return v > 0 ? v : pub }
  if (list === 'distribuidor')  { const v = Number(prices?.distribuidor)  || 0; return v > 0 ? v : pub }
  return pub
}
function basePricesOf(p) {
  return { publico: Number(p.price) || 0, mayorista: Number(p.price_wholesale) || 0, distribuidor: Number(p.price_distributor) || 0 }
}
function priceForClient(p, client) {
  return priceForList(basePricesOf(p), client?.price_list || 'publico')
}

function printTicket(sale, biz = {}, pointsInfo = null) {
  const bizName = biz.business_name || 'DELPA'
  const logoHtml = biz.business_logo ? `<img src="${biz.business_logo}" style="height:40px;object-fit:contain;display:block;margin:0 auto 4px" alt="logo">` : ''
  const saleNum = sale.sale_number || `#${sale.id}`
  const installLine = (sale.installments > 1)
    ? `<div class="row"><span>${sale.installments} cuotas de:</span><span>${formatCurrency(sale.total / sale.installments)} c/u</span></div>`
    : ''
  const tipoLabel = sale.tipo_cbte === 1 ? 'FACTURA A' : sale.tipo_cbte === 6 ? 'FACTURA B' : sale.tipo_cbte === 11 ? 'FACTURA C' : 'TICKET'
  const cbteNum = sale.cae && sale.pto_venta
    ? `${String(sale.pto_venta).padStart(4,'0')}-${String(sale.cbte_nro).padStart(8,'0')}`
    : ''
  const caeFmtVto = sale.cae_fch_vto
    ? String(sale.cae_fch_vto).replace(/(\d{4})(\d{2})(\d{2})/, '$3/$2/$1')
    : ''
  const html = `<!DOCTYPE html><html><head><meta charset="utf-8">
<style>
  * { margin:0; padding:0; box-sizing:border-box }
  body { font-family:monospace; font-size:12px; width:80mm; padding:4mm }
  h1 { font-size:16px; text-align:center; margin-bottom:4px }
  .center { text-align:center }
  .divider { border-top:1px dashed #000; margin:6px 0 }
  .row { display:flex; justify-content:space-between; margin:2px 0 }
  .bold { font-weight:bold }
  .total { font-size:16px }
  .tipo { text-align:center; font-size:13px; font-weight:bold; border:1px solid #000; padding:2px 8px; display:inline-block; margin:2px auto }
  @media print { @page { size:80mm auto; margin:0 } }
</style></head><body>
${logoHtml}<h1>${bizName}</h1>
${sale.is_training ? '<p class="center bold" style="border:2px solid #000;padding:3px;margin:3px 0;font-size:13px">TICKET DE PRÁCTICA — NO VÁLIDO</p>' : ''}
${biz.business_address ? `<p class="center">${biz.business_address}</p>` : ''}${biz.business_phone ? `<p class="center">Tel: ${biz.business_phone}</p>` : ''}${biz.business_cuit ? `<p class="center">CUIT: ${biz.business_cuit}</p>` : ''}
<p class="center" style="margin:3px 0"><span class="tipo">${tipoLabel}</span></p>
${cbteNum ? `<p class="center" style="font-size:11px">N° ${cbteNum}</p>` : ''}
<div class="divider"></div>
<div class="row"><span>Fecha:</span><span>${formatDateTime(sale.created_at)}</span></div>
<div class="row"><span>Venta N°:</span><span>${saleNum}</span></div>
${sale.client_name ? `<div class="row"><span>Cliente:</span><span>${sale.client_name}</span></div>` : ''}
${sale.seller_name ? `<div class="row"><span>Vendedora:</span><span>${sale.seller_name}</span></div>` : ''}
${sale.price_list && sale.price_list !== 'publico' ? `<div class="row"><span>Lista:</span><span>${sale.price_list === 'mayorista' ? 'Mayorista' : 'Distribuidor'}</span></div>` : ''}
<div class="divider"></div>
${(sale.items || []).map(it => `
<div class="row"><span>${it.product_name}${hasRealSize(it.size) ? ` T.${it.size}` : ''}${it.price_mode === 'tarjeta' ? ' (precio lista)' : ''}</span><span>x${it.quantity}</span></div>
<div class="row" style="padding-left:8px"><span>@ ${formatCurrency(it.unit_price)}</span><span>${formatCurrency(it.unit_price * it.quantity)}</span></div>
`).join('')}
<div class="divider"></div>
${sale.discount > 0 ? `<div class="row"><span>Subtotal:</span><span>${formatCurrency(sale.subtotal)}</span></div>
<div class="row"><span>Descuento${sale.discount_type === 'percent' && sale.discount_value ? ` (${sale.discount_value}%)` : ''}:</span><span>-${formatCurrency(sale.discount)}</span></div>` : ''}
${sale.surcharge_rate > 0 && biz.price_display_mode !== '1' ? `<div class="row"><span>Recargo ${sale.surcharge_rate}%:</span><span>+${formatCurrency(sale.total - (sale.subtotal - (sale.discount||0)))}</span></div>` : ''}
${sale.tipo_cbte === 1 ? (() => {
  // Factura A (Resp. Inscripto): se discrimina el IVA en el comprobante.
  // Factura B: NO se discrimina — el cliente ve solo el total final.
  const alic = parseFloat(biz.iva_alicuota || '21')
  const neto = Math.round((sale.total / (1 + alic / 100)) * 100) / 100
  const iva  = Math.round((sale.total - neto) * 100) / 100
  return `<div class="row"><span>Neto Gravado:</span><span>${formatCurrency(neto)}</span></div>
<div class="row"><span>IVA ${alic}%:</span><span>${formatCurrency(iva)}</span></div>`
})() : ''}
<div class="row bold total"><span>TOTAL:</span><span>${formatCurrency(sale.total)}</span></div>
${sale.payments && sale.payments.length > 0
  ? sale.payments.map(p =>
    `<div class="row"><span>${p.payment_method}${p.installments > 1 ? ` (${p.installments}c)` : ''}${p.surcharge_rate > 0 && biz.price_display_mode !== '1' ? ` +${p.surcharge_rate}%` : ''}:</span><span>${formatCurrency(p.final_amount)}</span></div>`
  ).join('')
  : `<div class="row"><span>Medio de pago:</span><span>${sale.payment_method}${sale.installments > 1 ? ` (${sale.installments} cuotas)` : ''}</span></div>
${installLine}`
}
${sale.amount_received > 0 ? `<div class="row"><span>Recibido:</span><span>${formatCurrency(sale.amount_received)}</span></div>
<div class="row bold"><span>Vuelto:</span><span>${formatCurrency(sale.change_given)}</span></div>` : ''}
${sale.cae ? `
<div class="divider"></div>
<p class="center bold" style="font-size:10px">COMPROBANTE ELECTRÓNICO AFIP/ARCA</p>
<div class="row"><span>CAE:</span><span style="font-size:10px">${sale.cae}</span></div>
${caeFmtVto ? `<div class="row"><span>Vto. CAE:</span><span>${caeFmtVto}</span></div>` : ''}
` : ''}
${sale.voided ? '<div class="divider"></div><p class="center bold" style="font-size:18px">*** ANULADA ***</p>' : ''}
${pointsInfo && pointsInfo.enabled && sale.client_name ? `
<div class="divider"></div>
<p class="center bold" style="font-size:13px;letter-spacing:0.5px">PROGRAMA DE FIDELIZACIÓN</p>
<p class="center" style="margin:4px 0">Puntos ganados hoy: <strong style="font-size:15px">+${pointsInfo.earned} pts</strong></p>
${pointsInfo.base != null ? `<p class="center" style="font-size:10px;color:#555;margin:2px 0">Puntos calculados sobre $${Number(pointsInfo.base).toLocaleString('es-AR')} (precio sin recargo)</p>` : ''}
<p class="center" style="margin:4px 0">Puntos acumulados: <strong style="font-size:15px">${pointsInfo.total} pts</strong></p>
${pointsInfo.expiringSoon && pointsInfo.expiringPts > 0 ? `<p class="center" style="margin:4px 0;font-size:11px">⚠️ Tenés ${pointsInfo.expiringPts} puntos que vencen el ${pointsInfo.expiresAt ? new Date(pointsInfo.expiresAt.replace(' ','T')).toLocaleDateString('es-AR') : ''}. ¡Usálos antes!</p>` : ''}
${pointsInfo.total >= (pointsInfo.minRedeem || 5) ? `<p class="center" style="font-size:11px;margin:2px 0">Podés canjear ${pointsInfo.total} pts = $${(pointsInfo.total * (pointsInfo.value || 0)).toLocaleString('es-AR')} de descuento</p>` : ''}` : ''}
<div class="divider"></div>
<p class="center" style="margin-top:4px">¡Gracias por su compra!</p>
${bizContactFooterHtml(biz)}
</body></html>`

  const w = window.open('', '_blank', 'width=400,height=600')
  w.document.write(html)
  w.document.close()
  w.onload = () => { w.print(); setTimeout(() => w.close(), 500) }
}

async function printTicketFetched(sale, biz) {
  let pointsInfo = null
  if (sale.client_id) {
    try {
      const [client, settings] = await Promise.all([
        api.clients.get(sale.client_id),
        api.settings.getAll(),
      ])
      if (settings.points_enabled === '1') {
        // Base sin recargo (ventas nuevas la guardan; fallback para las viejas).
        const base = (sale.subtotal_sin_recargo && sale.subtotal_sin_recargo > 0)
          ? sale.subtotal_sin_recargo
          : Math.max(0, (sale.subtotal || sale.total || 0) - (sale.discount || 0))
        pointsInfo = {
          enabled: true,
          earned: Math.floor(base / (Number(settings.points_per_pesos) || 1000)),
          base,
          total: client?.points ?? 0,
          value: Number(settings.point_value) || 100,
          minRedeem: Number(settings.points_min_redeem) || 5,
        }
      }
    } catch {}
  }
  printTicket(sale, biz, pointsInfo)
}

function printChangeTicket(sale, biz = {}, opts = {}) {
  const withPrices = !!opts.withPrices
  const bizName = biz.business_name || 'DELPA'
  const logoHtml = biz.business_logo ? `<img src="${biz.business_logo}" style="height:40px;object-fit:contain;display:block;margin:0 auto 4px" alt="logo">` : ''
  const html = `<!DOCTYPE html><html><head><meta charset="utf-8">
<style>
  * { margin:0; padding:0; box-sizing:border-box }
  body { font-family:monospace; font-size:12px; width:80mm; padding:4mm }
  h1 { font-size:16px; text-align:center; margin-bottom:4px }
  h2 { font-size:13px; text-align:center; margin:4px 0 }
  .center { text-align:center }
  .divider { border-top:1px dashed #000; margin:6px 0 }
  .row { display:flex; justify-content:space-between; margin:2px 0 }
  @media print { @page { size:80mm auto; margin:0 } }
</style></head><body>
${logoHtml}<h1>${bizName}</h1>
<h2>— TICKET DE CAMBIO —</h2>
<div class="divider"></div>
<div class="row"><span>Fecha:</span><span>${formatDateTime(sale.created_at)}</span></div>
${sale.client_name ? `<div class="row"><span>Cliente:</span><span>${sale.client_name}</span></div>` : ''}
<div class="divider"></div>
${(sale.returned_items && sale.returned_items.length) ? `
<div class="row"><strong>Devuelve:</strong></div>
${sale.returned_items.map(it => `
<div class="row"><span>${it.product_name}</span><span>x${it.quantity}</span></div>
${hasRealSize(it.size) || it.color ? `<div class="row" style="padding-left:8px">${hasRealSize(it.size) ? `<span>Talle: ${it.size}</span>` : ''}${it.color ? `<span>${it.color}</span>` : ''}</div>` : ''}
`).join('')}
<div class="divider"></div>
<div class="row"><strong>Se lleva:</strong></div>` : ''}
${(sale.items || []).map(it => `
<div class="row"><span>${it.product_name}</span><span>${withPrices && it.unit_price != null ? formatCurrency((it.unit_price || 0) * (it.quantity || 1)) : `x${it.quantity}`}</span></div>
<div class="row" style="padding-left:8px"><span>${hasRealSize(it.size) ? `Talle: ${it.size}${withPrices ? ` · x${it.quantity}` : ''}` : (withPrices ? `x${it.quantity}` : '')}</span>${it.color ? `<span>${it.color}</span>` : ''}</div>
`).join('')}
${withPrices && typeof sale.total === 'number' ? `<div class="divider"></div><div class="row" style="font-size:13px"><strong>Total:</strong><strong>${formatCurrency(sale.total)}</strong></div>` : ''}
${typeof sale.difference === 'number' && sale.difference !== 0 ? (
  sale.difference > 0
    ? `<div class="divider"></div>
${sale.surcharge_amount > 0 && biz.price_display_mode !== '1' ? `<div class="row"><span>Diferencia:</span><span>${formatCurrency(sale.difference)}</span></div>
<div class="row"><span>Recargo (${sale.surcharge_rate}%):</span><span>+${formatCurrency(sale.surcharge_amount)}</span></div>` : ''}
<div class="row" style="font-size:13px"><strong>Total abonado:</strong><strong>${formatCurrency(sale.difference + (sale.surcharge_amount || 0))}</strong></div>`
    : `<div class="divider"></div>
<div class="row" style="font-size:13px"><strong>Se devolvió:</strong><strong>${formatCurrency(Math.abs(sale.difference))}</strong></div>`
) : ''}
<div class="divider"></div>
<p class="center" style="margin-top:6px;font-size:11px">Conservá este ticket para cambios</p>
${bizContactFooterHtml(biz)}
</body></html>`

  const w = window.open('', '_blank', 'width=400,height=500')
  w.document.write(html)
  w.document.close()
  w.onload = () => { w.print(); setTimeout(() => w.close(), 500) }
}

// Tickets de cambio individuales para regalo (SIN precio), 2 por hoja A4.
// Tickets de cambio individuales (SIN precio) para impresora térmica de 80mm.
function printGiftTickets(tickets, biz = {}) {
  const bizName = (biz.business_name || 'DELPA').toUpperCase()
  const logo = biz.business_logo ? `<img src="${biz.business_logo}" alt="logo">` : ''
  const fmt = (d) => { try { return new Date(String(d).replace(' ', 'T')).toLocaleDateString('es-AR') } catch { return d } }
  const insta = biz.business_instagram ? `@${String(biz.business_instagram).replace(/^@/, '')}` : ''
  const addr = biz.business_address || ''
  const tel = biz.business_phone || ''
  const web = biz.business_website || ''
  const SEP = '================================'
  const SUB = '--------------------------------'
  // Contacto del negocio en el encabezado (solo campos completos)
  const header = [
    addr ? `<div class="c">${addr}</div>` : '',
    tel ? `<div class="c">Tel: ${tel}</div>` : '',
    web ? `<div class="c">${web}</div>` : '',
    insta ? `<div class="c">Instagram: ${insta}</div>` : '',
  ].join('')
  const block = (t) => `
    <div class="ticket-individual">
      ${logo}
      <div class="biz">${bizName}</div>
      ${header}
      <div class="sep">${SEP}</div>
      <div class="title">*** TICKET DE CAMBIO ***</div>
      <div class="sep">${SEP}</div>
      <div class="line">Nro: ${t.number}</div>
      <div class="line">Emision: ${fmt(t.issued_at)}</div>
      <div class="line">Valido hasta: ${fmt(t.expires_at)}</div>
      <div class="sep">${SUB}</div>
      <div class="prod">${(t.product_name || '').toUpperCase()}</div>
      ${hasRealSize(t.size) ? `<div class="line">TALLE: ${t.size}</div>` : ''}
      ${t.color ? `<div class="line">COLOR: ${t.color}</div>` : ''}
      <div class="sep">${SUB}</div>
      <div class="c">Presenta este ticket para</div>
      <div class="c">realizar el cambio por talle</div>
      <div class="c">o color disponible</div>
      <div class="sep">${SEP}</div>
      <div class="c">Sujeto a stock disponible</div>
      <div class="c">Sin devolucion de dinero</div>
      <div class="sep">${SEP}</div>
      <div class="end"></div>
    </div>`
  const html = `<!DOCTYPE html><html><head><meta charset="utf-8"><style>
    @page { size:80mm auto; margin:0 }
    * { margin:0; padding:0; box-sizing:border-box }
    body { width:80mm; margin:0; padding:0; font-family:'Courier New',monospace; color:#000 }
    .ticket-individual { width:76mm; margin:2mm; padding:4mm; font-size:11pt; page-break-after:always; border-bottom:2px dashed #000; padding-bottom:8mm; margin-bottom:10mm }
    .ticket-individual img { max-width:40mm; max-height:20mm; object-fit:contain; display:block; margin:0 auto 3mm }
    .biz { text-align:center; font-size:12pt; font-weight:bold }
    .title { text-align:center; font-size:13pt; font-weight:bold }
    .prod { font-size:12pt; font-weight:bold; margin:1mm 0 }
    .sep { font-size:9pt; white-space:nowrap; overflow:hidden; margin:1mm 0 }
    .line { font-size:11pt }
    .c { font-size:11pt; text-align:center }
    .end { height:10mm }
  </style></head><body>${tickets.map(block).join('')}</body></html>`
  const w = window.open('', '_blank', 'width=302,height=600')
  w.document.write(html); w.document.close()
  w.onload = () => { w.print(); setTimeout(() => w.close(), 600) }
}

export default function Sales() {
  const navigate = useNavigate()
  const { user } = useAuth()
  const [cashboxOpen, setCashboxOpen] = useState(null) // null=loading, false=closed, true=open
  const [tab, setTab] = useState('nueva')
  const [query, setQuery] = useState('')
  const [sizeFilter, setSizeFilter] = useState('')
  const [results, setResults] = useState([])
  const [showResults, setShowResults] = useState(false)
  const [cart, setCart] = useState([])
  const [promoResult, setPromoResult] = useState({ promos: [], totalDiscount: 0 })
  const [selectedProduct, setSelectedProduct] = useState(null)
  const [selectedSize, setSelectedSize] = useState(null)
  const [qty, setQty] = useState(1)
  const [discount, setDiscount] = useState(0)
  const [discountType, setDiscountType] = useState('amount') // 'amount' | 'percent'
  const [amountReceived, setAmountReceived] = useState('')   // efectivo: monto recibido
  const [transferReceived, setTransferReceived] = useState('') // transferencia (modo simple): monto recibido
  const receivedRef = useRef(null)
  const [paymentMethod, setPay] = useState('')          // v3.4.1: sin preselección (la vendedora elige)
  const [defaultPayMethod, setDefaultPayMethod] = useState('')  // '' = Ninguno · 'Efectivo' = preseleccionar
  const [installments, setInstallments] = useState(1)
  const [voucherType, setVoucherType] = useState('ticket')
  const [seller, setSeller] = useState('')
  const [sellers, setSellers] = useState([])
  const [surcharges, setSurcharges] = useState({})
  const [paymentMethods, setPaymentMethods] = useState(BASE_PAYMENT_METHODS)
  const [trainingMode, setTrainingMode] = useState(false)
  const [clientSearch, setClientSearch] = useState('')
  const [clientResults, setClientResults] = useState([])
  const [selectedClient, setSelectedClient] = useState(null)
  // Ref para leer el cliente actual dentro de addItemDirect (deps []), sin closure obsoleto.
  const selectedClientRef = useRef(null)
  useEffect(() => { selectedClientRef.current = selectedClient }, [selectedClient])
  // Espejo del carrito para chequear existencia de un ítem dentro de callbacks memoizados.
  const cartRef = useRef([])
  useEffect(() => { cartRef.current = cart }, [cart])
  // Precio de lista (v1.45.0): cuando un producto tiene price_tarjeta>0, se pregunta qué precio usar.
  // { productName, size, normal, tarjeta, onPick(mode) } | null
  const [priceChoice, setPriceChoice] = useState(null)
  const activeList = selectedClient?.price_list || 'publico'
  // Re-precia el carrito al cambiar la lista del cliente (preserva precios editados a mano).
  useEffect(() => {
    setCart(c => c.map(it => {
      if (!it.basePrices) return it
      if (it.priceMode === 'tarjeta') return it   // precio de lista fijo: no se re-precia por el tier del cliente
      const newUnit = priceForList(it.basePrices, activeList)
      const wasEdited = Number(it.editedPrice) !== Number(it.unitPrice)
      return { ...it, unitPrice: newUnit, editedPrice: wasEdited ? it.editedPrice : newUnit }
    }))
  }, [activeList]) // eslint-disable-line react-hooks/exhaustive-deps
  const [completing, setCompleting] = useState(false)
  const [lastSale, setLastSale] = useState(null)
  const [lastSalePoints, setLastSalePoints] = useState(null)
  const [sucursalId, setSucursalId] = useState(null)

  // Persistencia del carrito + ventas pausadas (Mejora 2)
  const [restoreBanner, setRestoreBanner] = useState(null)   // { count } | null
  const [pausedSales, setPausedSales] = useState([])
  const [pauseModal, setPauseModal] = useState(false)
  const restoredRef = useRef(false)
  const savedCartRaw = useRef(undefined)
  if (savedCartRaw.current === undefined) {
    // Se lee UNA vez en el primer render, antes de que el efecto de persistencia pueda pisarlo.
    try { savedCartRaw.current = localStorage.getItem('carrito_activo') } catch { savedCartRaw.current = null }
  }

  // Split payment
  const [splitPayment, setSplitPayment] = useState(false)
  const [paymentRows, setPaymentRows] = useState([{ method: 'Efectivo', baseAmount: '', installments: 1 }])

  const [history, setHistory] = useState({ sales: [], total: 0, pages: 1 })
  const [hPage, setHPage] = useState(1)
  const [hFrom, setHFrom] = useState('')
  const [hTo, setHTo] = useState('')
  const [hLoading, setHLoading] = useState(false)

  // Tienda Nube orders tab
  const [tnConnected, setTnConnected] = useState(false)
  const [tnOrders, setTnOrders] = useState([])
  const [tnLoading, setTnLoading] = useState(false)
  const [tnImporting, setTnImporting] = useState(null)
  const [tnUnmarking, setTnUnmarking] = useState(null)
  const [tnFilter, setTnFilter] = useState('all') // 'all' | 'pending' | 'imported'

  // Detail modal
  const [detailModal, setDetailModal] = useState(null)
  // Void modal
  const [voidModal, setVoidModal] = useState(null)
  const [voidReason, setVoidReason] = useState('')
  const [voiding, setVoiding] = useState(false)

  // Exchange modal (multi-producto)
  const [exchangeModal, setExchangeModal] = useState(false)
  const [exchReturnRows, setExchReturnRows] = useState([])
  const [exchNewRows, setExchNewRows] = useState([])
  const [exchClient, setExchClient] = useState(null)
  const [exchClientSearch, setExchClientSearch] = useState('')
  const [exchTicketNum, setExchTicketNum] = useState('')
  const [exchTicketMsg, setExchTicketMsg] = useState(null) // { ok, error }
  const [exchClientResults, setExchClientResults] = useState([])
  const [exchPayMethod, setExchPayMethod] = useState('Efectivo')
  const [exchInstallments, setExchInstallments] = useState(1)
  const [exchRefundMode, setExchRefundMode] = useState('cash') // diff<0: 'cash'|'credit'
  const [exchNotes, setExchNotes] = useState('')
  const [exchProcessing, setExchProcessing] = useState(false)
  const exchRowSeq = useRef(0)
  const exchRowTimers = useRef({})

  // Mercado Pago QR modal
  const [mpModal, setMpModal] = useState(false)
  const [mpOrderId, setMpOrderId] = useState(null)
  const [mpPendingAmount, setMpPendingAmount] = useState(0)
  const [mpTimeLeft, setMpTimeLeft] = useState(300)
  const [mpSuccess, setMpSuccess] = useState(null)
  const [mpError, setMpError] = useState('')
  const mpPollingRef = useRef(null)
  const mpTimerRef = useRef(null)

  // Voucher discount (vale de descuento)
  const [valeCode, setValeCode] = useState('')
  const [valeInput, setValeInput] = useState('')
  const [valeDiscount, setValeDiscount] = useState(0)
  const [valeKind, setValeKind] = useState(null) // 'fixed'|'percent'
  const [valeValidating, setValeValidating] = useState(false)
  const [valeError, setValeError] = useState('')
  const [valeInfo, setValeInfo] = useState(null)

  // Return modal
  const [returnModal, setReturnModal] = useState(false)
  const [changeTicketModal, setChangeTicketModal] = useState(null) // venta para opciones de ticket de cambio
  const [giftSel, setGiftSel] = useState({})                        // índices de productos seleccionados para regalo
  const [giftBusy, setGiftBusy] = useState(false)
  const [retSaleSearch, setRetSaleSearch] = useState('')
  const [retSaleData, setRetSaleData] = useState(null)
  const [retSaleLoading, setRetSaleLoading] = useState(false)
  const [retSelectedItems, setRetSelectedItems] = useState(new Set())
  const [retReason, setRetReason] = useState('')
  const [retResolution, setRetResolution] = useState('cash')
  const [retProcessing, setRetProcessing] = useState(false)

  const searchRef = useRef()

  const searchProducts = useCallback(debounce(async (q) => {
    if (q.length < 2) { setResults([]); return }
    const res = await api.products.search(q)
    setResults(res)
    setShowResults(true)
  }, 280), [])

  const searchClients = useCallback(debounce(async (q) => {
    if (q.length < 2) { setClientResults([]); return }
    const res = await api.clients.list({ search: q, limit: 6 })
    setClientResults(res.clients || [])
  }, 280), [])

  const searchExchClients = useCallback(debounce(async (q) => {
    if (q.length < 2) { setExchClientResults([]); return }
    const res = await api.clients.list({ search: q, limit: 6 })
    setExchClientResults(res.clients || [])
  }, 280), [])

  useEffect(() => { searchProducts(query) }, [query, searchProducts])
  useEffect(() => { searchClients(clientSearch) }, [clientSearch, searchClients])
  useEffect(() => { searchExchClients(exchClientSearch) }, [exchClientSearch, searchExchClients])

  const loadHistory = useCallback(async () => {
    setHLoading(true)
    try {
      const res = await api.sales.list({ page: hPage, limit: 25, from: hFrom || undefined, to: hTo || undefined, includeVoided: true })
      setHistory(res)
    } finally { setHLoading(false) }
  }, [hPage, hFrom, hTo])

  useEffect(() => { if (tab === 'historial') loadHistory() }, [tab, loadHistory])

  const loadTnOrders = useCallback(async () => {
    setTnLoading(true)
    try {
      const res = await api.tn.getOrders({ status: 'open' })
      setTnOrders(res.orders || [])
    } catch {}
    finally { setTnLoading(false) }
  }, [])

  useEffect(() => {
    api.tn.status().then(s => setTnConnected(s?.connected || false)).catch(() => {})
    const unsub = window.electron.on('tn:status', s => setTnConnected(s?.connected || false))
    return unsub
  }, [])

  useEffect(() => { if (tab === 'pedidos-web' && tnConnected) loadTnOrders() }, [tab, tnConnected, loadTnOrders])

  const reloadSettings = useCallback((applyAutoSelect = false) => {
    api.sellers.list().then(list => {
      setSellers(list)
      if (applyAutoSelect && user?.username) {
        const match = list.find(s => s.name.toLowerCase() === user.username.toLowerCase())
        const autoName = match ? match.name : (user.role === 'vendedor' ? user.username : '')
        if (autoName) setSeller(autoName)
      }
    }).catch(() => {})

    api.settings.getAll().then(all => {
      try { setSurcharges({ ...DEFAULT_SURCHARGES, ...JSON.parse(all.surcharges_json || '{}') }) } catch {}
      try {
        const custom = JSON.parse(all.custom_payment_methods || '[]')
        const baseIds = new Set(BASE_PAYMENT_METHODS.map(m => m.id))
        const extra = custom.filter(id => id && !baseIds.has(id))
        setPaymentMethods(extra.length > 0
          ? [...BASE_PAYMENT_METHODS, ...extra.map(id => ({ id, icon: CreditCard, color: 'text-zinc-400' }))]
          : BASE_PAYMENT_METHODS)
      } catch {}
      if (all.current_sucursal_id) setSucursalId(Number(all.current_sucursal_id) || null)
      // v3.4.1: medio de pago por defecto. 'Efectivo' preselecciona; cualquier otro valor
      // (incl. ausente) = "Ninguno": arranca sin selección. No pisa una elección ya hecha.
      const def = all.payment_method_default === 'Efectivo' ? 'Efectivo' : ''
      setDefaultPayMethod(def)
      setPay(prev => prev || def)
    }).catch(() => {})
  }, [user])

  // Auto-complete sale 3 seconds after MP payment detected
  useEffect(() => {
    if (!mpSuccess) return
    const t = setTimeout(() => handleMpPaymentConfirmed(mpSuccess), 3000)
    return () => clearTimeout(t)
  }, [mpSuccess]) // eslint-disable-line react-hooks/exhaustive-deps

  // Cleanup MP polling on unmount
  useEffect(() => () => stopMpPolling(), []) // eslint-disable-line react-hooks/exhaustive-deps

  // Check cashbox on mount
  useEffect(() => {
    api.cashbox.current().then(cb => setCashboxOpen(!!cb)).catch(() => setCashboxOpen(false))
    reloadSettings(true)
  }, [user, reloadSettings])

  // Reload sellers whenever any setting is saved (e.g. from Settings page)
  useEffect(() => {
    const unsub = window.electron.on('settings:changed', () => reloadSettings(false))
    return unsub
  }, [reloadSettings])

  // Points redemption
  const [pointsCfg, setPointsCfg] = useState({ enabled: false, perPesos: 1000, value: 100, minRedeem: 5 })
  const [redeemPoints, setRedeemPoints] = useState(false)

  const [biz, setBiz] = useState({})
  // Promociones (v1.48.0): al cambiar el carrito, consultar qué promos aplican.
  // Va DESPUÉS de declarar `biz` (su dependencia) para no entrar en la TDZ.
  useEffect(() => {
    const enabled = biz.mod_promotions === '1'
    if (!enabled || cart.length === 0) { setPromoResult({ promos: [], totalDiscount: 0 }); return }
    let on = true
    const items = cart.map(it => ({ productId: it.productId, quantity: it.qty, unitPrice: Number(it.editedPrice) || 0 }))
    api.promotions.check(items).then(r => { if (on) setPromoResult(r || { promos: [], totalDiscount: 0 }) }).catch(() => {})
    return () => { on = false }
  }, [cart, biz.mod_promotions])
  const [condFiscal, setCondFiscal] = useState('RI')
  const [facturaModal, setFacturaModal] = useState(false)
  // tipoCbte initialises to 0 — always overwritten by handleFacturar before modal opens
  const [facturaForm, setFacturaForm] = useState({ tipoCbte: 0, docTipo: 99, docNro: '' })
  const [facturaAfipError, setFacturaAfipError] = useState('')
  const [facturando, setFacturando] = useState(false)
  const [facturaSuccess, setFacturaSuccess] = useState(null) // { afip, sale } after CAE ok
  const [postEmailInput, setPostEmailInput] = useState('')
  const [postPhoneInput, setPostPhoneInput] = useState('')
  const [sendingEmail, setSendingEmail] = useState(false)

  // Post-INGRESAR (no-CAE) share modal
  const [postSaleModal, setPostSaleModal] = useState(null) // saleData after INGRESAR
  const [postSaleEmail, setPostSaleEmail] = useState('')
  const [postSalePhone, setPostSalePhone] = useState('')
  const [postSaleEmailSending, setPostSaleEmailSending] = useState(false)
  useEffect(() => {
    api.settings.getAll().then(all => {
      setBiz(all)
      setPointsCfg({
        enabled: all.points_enabled === '1',
        perPesos: Number(all.points_per_pesos) || 1000,
        value: Number(all.point_value) || 100,
        minRedeem: Number(all.points_min_redeem) || 5,
      })
    }).catch(() => {})
    api.afip.status().then(s => {
      const cf = s.condFiscal || 'RI'
      setCondFiscal(cf)
      // If current voucherType is not valid for this condFiscal, reset to ticket
      if (cf === 'MONO') setVoucherType(v => (v === 'factura_a' || v === 'factura_b') ? 'ticket' : v)
    }).catch(() => {})
  }, [])

  // ── Barcode scanner ──────────────────────────────────────────────────────────
  const [barcodeEnabled, setBarcodeEnabled] = useState(false)
  const [sizePickModal, setSizePickModal] = useState(null) // { product, sizes }
  const [flashKey, setFlashKey] = useState(null)           // key of row to flash
  const [multiScanConfirm, setMultiScanConfirm] = useState(null) // { key, count, name, sz }
  const [waitlistModal, setWaitlistModal] = useState(null) // { product, size } no-stock case
  const bcBufRef = useRef('')
  const bcLastRef = useRef(0)
  const bcMultiRef = useRef({ code: null, count: 0, ts: 0 })

  useEffect(() => {
    api.settings.get('barcode_scanner').then(v => setBarcodeEnabled(v === '1')).catch(() => {})
    const unsub = window.electron.on('settings:changed', () => {
      api.settings.get('barcode_scanner').then(v => setBarcodeEnabled(v === '1')).catch(() => {})
    })
    return unsub
  }, [])

  // Devuelve el foco al buscador de productos para que SIEMPRE quede listo para escribir
  // (tras agregar al carrito, cerrar un modal, confirmar una venta, etc.). Usa un pequeño
  // timeout para correr después de que React re-renderice / desmonte el modal.
  const focusSearch = useCallback(() => {
    setTimeout(() => {
      const el = searchRef.current
      if (el && !el.disabled && !el.readOnly) { try { el.focus() } catch {} }
    }, 60)
  }, [])

  const addItemDirect = useCallback((p, sz, mode) => {
    const sizeInfo = (p.sizes || []).find(s => s.size === sz)
    if (!sizeInfo || sizeInfo.stock < 1) { playBeep('error'); toast.error('Stock insuficiente'); return false }
    const key = `${p.id}-${sz}`
    // Precio de lista: si el producto tiene price_tarjeta>0 y el ítem es NUEVO, preguntar qué precio usar.
    const resolvedMode = (mode === 'tarjeta' || mode === 'normal') ? mode : null
    const existsInCart = cartRef.current.some(it => it.key === key)
    if (!resolvedMode && !existsInCart && Number(p.price_tarjeta) > 0) {
      const normal = priceForList(basePricesOf(p), selectedClientRef.current?.price_list || 'publico')
      setPriceChoice({
        productName: p.name, size: sz, normal, tarjeta: Number(p.price_tarjeta),
        onPick: (chosen) => { setPriceChoice(null); addItemDirect(p, sz, chosen) },
      })
      return false
    }
    let wasIncrement = false
    setCart(c => {
      const existing = c.find(it => it.key === key)
      if (existing) {
        if (existing.qty + 1 > sizeInfo.stock) return c
        wasIncrement = true
        return c.map(it => it.key === key ? { ...it, qty: it.qty + 1 } : it)
      }
      const basePrices = basePricesOf(p)
      const listPrice = priceForList(basePrices, selectedClientRef.current?.price_list || 'publico')
      const tarjeta = Number(p.price_tarjeta) || 0
      const useTarjeta = resolvedMode === 'tarjeta' && tarjeta > 0
      const unit = useTarjeta ? tarjeta : listPrice
      return [...c, {
        key,
        productId: p.id,
        productName: p.name,
        editedName: p.name,
        size: sz,
        unitPrice: unit,
        editedPrice: unit,
        basePrices,
        priceTarjeta: tarjeta,
        priceMode: useTarjeta ? 'tarjeta' : 'normal',
        unitCost: p.cost || 0,
        qty: 1,
        maxStock: sizeInfo.stock,
        color: p.color || '',
      }]
    })
    // Flash the row that was updated/added
    setFlashKey(key)
    setTimeout(() => setFlashKey(null), 700)
    playBeep('success')
    if (wasIncrement) {
      toast.success(`${p.name} T.${sz} ×+1`, { duration: 1200 })
    } else {
      toast.success(`${p.name} T.${sz} agregado`)
      setQuery(''); setSelectedProduct(null); setSelectedSize(null); setQty(1)
      focusSearch()
    }
    return true
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  // Venta rápida desde "Buscar por talle" (módulo Productos): agrega el item al montar.
  useEffect(() => {
    let raw = null
    try { raw = sessionStorage.getItem('delpa_pending_sale_item') } catch {}
    if (!raw) return
    try { sessionStorage.removeItem('delpa_pending_sale_item') } catch {}
    try {
      const item = JSON.parse(raw)
      if (item && item._size) {
        setTab('nueva')
        setTimeout(() => addItemDirect(item, item._size), 120)
      }
    } catch {}
  }, [addItemDirect])

  const handleBarcodeInput = useCallback(async (code) => {
    try {
      const result = await api.products.searchByBarcode(code)
      if (!result) {
        playBeep('error')
        toast.error(`Código ${code} no encontrado`)
        return
      }

      let addedSize = null

      if (result.matchedSize) {
        if (result.matchedStock === 0) {
          playBeep('error')
          toast.error(`Sin stock: ${result.name} T.${result.matchedSize}`)
          setWaitlistModal({ product: result, size: result.matchedSize })
          return
        }
        addItemDirect(result, result.matchedSize)
        addedSize = result.matchedSize
      } else {
        const available = (result.sizes || []).filter(s => s.stock > 0)
        if (available.length === 0) {
          playBeep('error')
          toast.error(`Sin stock de ${result.name}`)
          setWaitlistModal({ product: result, size: '' })
          return
        } else if (available.length === 1) {
          addItemDirect(result, available[0].size)
          addedSize = available[0].size
        } else {
          setSizePickModal({ product: result, sizes: available })
          return
        }
      }

      // Multi-scan tracking
      if (addedSize) {
        const m = bcMultiRef.current
        const now = Date.now()
        if (m.code === code && now - m.ts < 3000) {
          m.count++
          m.ts = now
          if (m.count === 3) {
            setMultiScanConfirm({ key: `${result.id}-${addedSize}`, count: m.count, name: result.name, sz: addedSize })
          }
        } else {
          m.code = code; m.count = 1; m.ts = now
        }
      }
    } catch {}
  }, [addItemDirect]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!barcodeEnabled) return
    const onKeyDown = (e) => {
      const tag = e.target.tagName
      if (tag === 'SELECT' || tag === 'TEXTAREA') return
      if (tag === 'INPUT' && e.target !== searchRef.current) return
      const now = Date.now()
      if (now - bcLastRef.current > 250) bcBufRef.current = ''
      bcLastRef.current = now
      if (e.key === 'Enter') {
        const code = bcBufRef.current.trim()
        bcBufRef.current = ''
        if (code.length >= 4) {
          e.preventDefault()
          handleBarcodeInput(code)
        }
        return
      }
      if (e.key.length === 1) bcBufRef.current += e.key
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [barcodeEnabled, handleBarcodeInput])
  // ─────────────────────────────────────────────────────────────────────────────

  // Al montar la página (o volver a ella desde otra ruta), enfocar el buscador automáticamente
  useEffect(() => {
    const t = setTimeout(() => {
      if (searchRef.current && !searchRef.current.disabled && !searchRef.current.readOnly) {
        try { searchRef.current.focus() } catch {}
      }
    }, 120)
    return () => clearTimeout(t)
  }, [])

  // Red de seguridad anti "buscador bloqueado": al cerrar un modal o completar una acción,
  // el elemento que tenía el foco se desmonta y el foco cae al <body>; el buscador queda
  // visualmente normal pero no recibe teclas hasta hacer click. Si el foco se pierde del
  // todo estando en la pestaña de venta y sin modales abiertos, se lo devolvemos al buscador.
  useEffect(() => {
    if (tab !== 'nueva') return
    const onFocusOut = (e) => {
      if (e.relatedTarget) return // el foco pasó a otro elemento real: no interferir
      setTimeout(() => {
        if (tab !== 'nueva') return
        const ae = document.activeElement
        const typeable = ae && ae !== document.body &&
          (ae.tagName === 'INPUT' || ae.tagName === 'TEXTAREA' || ae.tagName === 'SELECT' || ae.isContentEditable)
        if (typeable) return // ya hay foco en algo donde se puede escribir
        if (document.querySelector('.modal-overlay')) return // hay un modal abierto: no robar el foco
        const el = searchRef.current
        if (el && !el.disabled && !el.readOnly) { try { el.focus() } catch {} }
      }, 180) // > duración de la animación de salida del modal (150ms)
    }
    document.addEventListener('focusout', onFocusOut)
    return () => document.removeEventListener('focusout', onFocusOut)
  }, [tab])
  // ─────────────────────────────────────────────────────────────────────────────

  const selectProduct = (p) => {
    setSelectedProduct(p)
    const sizesArr = p.sizes || []
    // Si hay filtro de talle activo y el producto lo tiene con stock, lo pre-selecciona.
    let preSize = sizeFilter.trim()
      ? sizesArr.find(s => sizeMatches(s.size) && s.stock > 0)?.size || null
      : null
    // Talle único / N/A → preseleccionar la única fila (no hace falta elegir talle).
    // Rubros sin talles (almacén, ferretería, etc.): no se elige talle, igual que no_sizes.
    if (!preSize && (p.no_sizes || sizesArr.length === 1 || !rubroHasSizes(biz.rubro))) preSize = sizesArr[0]?.size || 'N/A'
    setSelectedSize(preSize)
    setQty(1)
    setQuery(p.name)
    setShowResults(false)
  }

  const addToCart = (mode) => {
    if (!selectedProduct || !selectedSize) return toast.error('Seleccioná un talle')
    const sizeInfo = selectedProduct.sizes?.find(s => s.size === selectedSize)
    const isNA = selectedSize === 'N/A'
    if (!isNA && (!sizeInfo || sizeInfo.stock < qty)) return toast.error('Stock insuficiente')

    const key = `${selectedProduct.id}-${selectedSize}`
    const existing = cart.find(c => c.key === key)
    // Precio de lista: si el producto tiene price_tarjeta>0 y el ítem es NUEVO, preguntar qué precio usar.
    // (mode puede llegar como el event del onClick; solo aceptamos 'normal'/'tarjeta'.)
    const resolvedMode = (mode === 'tarjeta' || mode === 'normal') ? mode : null
    if (!resolvedMode && !existing && Number(selectedProduct.price_tarjeta) > 0) {
      const normal = priceForList(basePricesOf(selectedProduct), selectedClient?.price_list || 'publico')
      setPriceChoice({
        productName: selectedProduct.name, size: selectedSize,
        normal, tarjeta: Number(selectedProduct.price_tarjeta),
        onPick: (chosen) => { setPriceChoice(null); addToCart(chosen) },
      })
      return
    }
    if (existing) {
      if (!isNA && existing.qty + qty > sizeInfo.stock) return toast.error('Stock insuficiente')
      setCart(c => c.map(it => it.key === key ? { ...it, qty: it.qty + qty } : it))
    } else {
      const basePrices = basePricesOf(selectedProduct)
      const listPrice = priceForList(basePrices, selectedClient?.price_list || 'publico')
      const tarjeta = Number(selectedProduct.price_tarjeta) || 0
      const useTarjeta = resolvedMode === 'tarjeta' && tarjeta > 0
      const unit = useTarjeta ? tarjeta : listPrice
      setCart(c => [...c, {
        key,
        productId: selectedProduct.id,
        productName: selectedProduct.name,
        editedName: selectedProduct.name,
        size: selectedSize,
        unitPrice: unit,
        editedPrice: unit,
        basePrices,
        priceTarjeta: tarjeta,
        priceMode: useTarjeta ? 'tarjeta' : 'normal',
        unitCost: selectedProduct.cost || 0,
        qty,
        maxStock: isNA ? 999 : sizeInfo.stock,
        color: selectedProduct.color || '',
      }])
    }
    setQuery(''); setSelectedProduct(null); setSelectedSize(null); setQty(1)
    toast.success(`${selectedProduct.name} T.${selectedSize} agregado`)
    focusSearch()
  }

  const updateQty = (key, delta) =>
    setCart(c => c.map(it => it.key === key
      ? { ...it, qty: Math.max(1, Math.min(it.maxStock, it.qty + delta)) }
      : it
    ))

  const updateCartField = (key, field, value) =>
    setCart(c => c.map(it => it.key === key ? { ...it, [field]: value } : it))

  // Alterna una línea del carrito entre precio normal (tier) y precio de lista (price_tarjeta).
  const switchPriceMode = (key, mode) =>
    setCart(c => c.map(it => {
      if (it.key !== key) return it
      const normal = priceForList(it.basePrices, activeList)
      const unit = mode === 'tarjeta' ? (Number(it.priceTarjeta) || normal) : normal
      return { ...it, priceMode: mode, unitPrice: unit, editedPrice: unit }
    }))

  const removeItem = (key) => { setCart(c => c.filter(it => it.key !== key)); toast('Producto quitado del carrito', { duration: 2000 }) }

  const surchargeRate = surcharges[getSurchargeKey(paymentMethod, installments)] ?? 0
  // Modo "precio lista / precio efectivo": oculta la palabra "Recargo" y muestra solo el precio final.
  const listaEfectivo = biz.price_display_mode === '1'
  const subtotal = cart.reduce((s, it) => s + (Number(it.editedPrice) || 0) * it.qty, 0)
  const discountPct = discountType === 'percent' ? Math.min(Math.max(Number(discount) || 0, 0), 100) : 0
  const discountAmt = discountType === 'percent'
    ? Math.min(subtotal * discountPct / 100, subtotal)
    : Math.min(Math.max(Number(discount) || 0, 0), subtotal)
  const clientPoints = selectedClient?.points ?? 0
  const canRedeem = pointsCfg.enabled && clientPoints >= pointsCfg.minRedeem
  const pointsDiscount = redeemPoints && canRedeem ? Math.min(clientPoints * pointsCfg.value, subtotal - discountAmt) : 0
  const computedValeDiscount = valeDiscount > 0 ? Math.min(valeDiscount, subtotal - discountAmt - pointsDiscount) : 0
  // Descuento por promociones (v1.48.0): tope = lo que queda del subtotal tras los otros descuentos.
  const promoDiscount = (biz.mod_promotions === '1')
    ? Math.min(Number(promoResult.totalDiscount) || 0, Math.max(0, subtotal - discountAmt - pointsDiscount - computedValeDiscount))
    : 0
  const promoApplied = promoDiscount > 0 ? promoResult.promos.map(p => p.name).join(', ') : ''
  const net = subtotal - discountAmt - pointsDiscount - computedValeDiscount - promoDiscount
  const surchargeAmt = net * surchargeRate / 100
  const singleTotal = net + surchargeAmt
  const perInstallment = installments > 1 ? singleTotal / installments : 0

  // Split payment computed values
  const splitRows = splitPayment ? paymentRows.map(r => {
    const base = Number(r.baseAmount) || 0
    const rate = surcharges[getSurchargeKey(r.method, r.installments)] ?? 0
    const surAmt = base * rate / 100
    return { ...r, base, rate, surAmt, final: base + surAmt }
  }) : []
  const splitBaseTotal = splitRows.reduce((s, r) => s + r.base, 0)
  const splitFinalTotal = splitRows.reduce((s, r) => s + r.final, 0)
  const splitRemaining = net - splitBaseTotal

  const total = splitPayment ? splitFinalTotal : singleTotal

  // v3.4.1: no se puede confirmar sin medio de pago. En pago único: debe haber uno elegido.
  // En pago dividido: la suma asignada debe cubrir el total.
  const payReady = splitPayment ? (net <= 0 || splitRemaining <= 0.01) : !!paymentMethod

  // Vuelto en efectivo (solo medio único = Efectivo)
  const isCash = !splitPayment && paymentMethod === 'Efectivo'
  const receivedAmt = Number(amountReceived) || 0
  const cashInsufficient = isCash && amountReceived !== '' && receivedAmt < total
  const changeAmt = isCash && receivedAmt >= total ? receivedAmt - total : 0

  // Transferencia (medio único): monto recibido editable, igual que Efectivo.
  const isTransfer = !splitPayment && paymentMethod === 'Transferencia'
  const transferReceivedAmt = Number(transferReceived) || 0
  const transferInsufficient = isTransfer && transferReceived !== '' && transferReceivedAmt < total
  const transferDiff = isTransfer && transferReceivedAmt > total ? transferReceivedAmt - total : 0

  const updatePaymentRow = (i, field, value) =>
    setPaymentRows(rows => rows.map((r, idx) => idx === i ? { ...r, [field]: value } : r))

  const addPaymentRow = () =>
    setPaymentRows(rows => [...rows, { method: 'Efectivo', baseAmount: '', installments: 1 }])

  const removePaymentRow = (i) =>
    setPaymentRows(rows => rows.filter((_, idx) => idx !== i))

  const enableSplitPayment = () => {
    setPaymentRows([
      { method: paymentMethod, baseAmount: '', installments },
      { method: 'Efectivo', baseAmount: '', installments: 1 },
    ])
    setSplitPayment(true)
  }

  const clearCart = () => {
    setCart([]); setDiscount(0); setDiscountType('amount'); setAmountReceived(''); setTransferReceived(''); setSelectedProduct(null); setSelectedSize(null); setQty(1)
    setSelectedClient(null); setClientSearch(''); setQuery('')
    setSplitPayment(false); setPaymentRows([{ method: 'Efectivo', baseAmount: '', installments: 1 }])
    setPay(defaultPayMethod) // v3.4.1: nueva venta sin preselección (o el default configurado)
    setRedeemPoints(false)
    setValeCode(''); setValeInput(''); setValeDiscount(0); setValeKind(null); setValeInfo(null); setValeError('')
    focusSearch()
  }

  // ── Mejora 2: persistencia del carrito + ventas pausadas ────────────────────
  // Valida contra la DB (vía IPC existente products:get) que los items sigan con stock.
  const validateItemsStock = useCallback(async (items) => {
    const list = Array.isArray(items) ? items : []
    const ids = [...new Set(list.map(it => it.productId))]
    const stockMap = {}
    await Promise.all(ids.map(async (id) => {
      try {
        const p = await api.products.get(id)
        if (p && Array.isArray(p.sizes)) for (const s of p.sizes) stockMap[`${id}-${s.size}`] = s.stock
      } catch {}
    }))
    const kept = [], removed = []
    for (const it of list) {
      if (it.size === 'N/A') { kept.push(it); continue } // productos sin concepto de talle
      const stock = stockMap[`${it.productId}-${it.size}`]
      if (stock === undefined || stock <= 0) { removed.push(it); continue }
      kept.push({ ...it, qty: Math.min(it.qty, stock), maxStock: stock })
    }
    return { kept, removed }
  }, [])

  const loadPaused = useCallback(() => {
    api.pausedSales.list().then(rows => setPausedSales(rows || [])).catch(() => {})
  }, [])
  useEffect(() => { loadPaused() }, [loadPaused])

  // Guardar el carrito activo en localStorage (solo si hay al menos 1 item).
  useEffect(() => {
    try {
      if (cart.length >= 1) {
        localStorage.setItem('carrito_activo', JSON.stringify({
          items: cart,
          client: selectedClient ? {
            id: selectedClient.id, name: selectedClient.name, points: selectedClient.points,
            balance: selectedClient.balance, email: selectedClient.email, phone: selectedClient.phone,
          } : null,
          discount, discountType, paymentMethod,
        }))
      } else {
        localStorage.removeItem('carrito_activo')
      }
    } catch {}
  }, [cart, selectedClient, discount, discountType, paymentMethod])

  // Restaurar el carrito guardado al montar (con validación de stock).
  useEffect(() => {
    if (restoredRef.current) return
    restoredRef.current = true
    const raw = savedCartRaw.current
    if (!raw) return
    let saved
    try { saved = JSON.parse(raw) } catch { return }
    const items = Array.isArray(saved?.items) ? saved.items : []
    if (items.length === 0) return
    ;(async () => {
      const { kept, removed } = await validateItemsStock(items)
      if (kept.length === 0) { try { localStorage.removeItem('carrito_activo') } catch {} ; return }
      setCart(kept)
      if (saved.client) setSelectedClient(saved.client)
      if (saved.discount != null) setDiscount(saved.discount)
      if (saved.discountType) setDiscountType(saved.discountType)
      if (saved.paymentMethod) setPay(saved.paymentMethod)
      setRestoreBanner({ count: kept.length })
      for (const r of removed)
        toast.warning(`⚠️ Se quitó ${r.editedName || r.productName} T.${r.size} porque ya no tiene stock disponible`, { duration: 4000 })
    })()
  }, [validateItemsStock])

  const pauseCurrentSale = async () => {
    if (cart.length === 0) return toast.error('El carrito está vacío')
    const res = await api.pausedSales.create({
      items: cart,
      client_id: selectedClient?.id || null,
      client_name: selectedClient?.name || '',
      discount, discount_type: discountType,
      payment_method: paymentMethod, total,
    })
    if (!res.ok) return toast.error(res.error || 'No se pudo pausar la venta')
    clearCart()
    try { localStorage.removeItem('carrito_activo') } catch {}
    setRestoreBanner(null)
    loadPaused()
    setPauseModal(false)
    toast('⏸ Venta pausada', { duration: 2000 })
  }

  const resumePausedSale = async (p) => {
    const { kept, removed } = await validateItemsStock(p.items || [])
    if (kept.length === 0) {
      toast.error('Esa venta pausada ya no tiene productos con stock')
      await api.pausedSales.delete(p.id); loadPaused(); return
    }
    let client = null
    if (p.client_id) { try { client = await api.clients.get(p.client_id) } catch {} }
    setCart(kept)
    setSelectedClient(client || (p.client_id ? { id: p.client_id, name: p.client_name } : null))
    setDiscount(p.discount || 0)
    setDiscountType(p.discount_type || 'amount')
    setPay(p.payment_method || defaultPayMethod)
    setRestoreBanner(null)
    for (const r of removed)
      toast.warning(`⚠️ Se quitó ${r.editedName || r.productName} T.${r.size} porque ya no tiene stock disponible`, { duration: 4000 })
    await api.pausedSales.delete(p.id)
    loadPaused()
    setPauseModal(false)
    toast.success('Venta retomada', { duration: 2000 })
  }

  const discardPausedSale = async (id) => { await api.pausedSales.delete(id); loadPaused() }
  const newCleanSale = () => { clearCart(); try { localStorage.removeItem('carrito_activo') } catch {} ; setRestoreBanner(null); setPauseModal(false) }

  // Modo entrenamiento: refleja el flag global (settings.training_mode).
  useEffect(() => {
    api.training.status().then((s) => setTrainingMode(!!s.active)).catch(() => {})
    const onChange = (e) => setTrainingMode(!!e.detail)
    window.addEventListener('training:changed', onChange)
    return () => window.removeEventListener('training:changed', onChange)
  }, [])

  // Venta de PRÁCTICA: no toca stock/caja/puntos/AFIP. Solo imprime ticket de práctica
  // y la registra en sales_training (que se borra al salir del modo entrenamiento).
  const completePracticeSale = async () => {
    const items = cart.map((it) => ({
      product_name: it.editedName || it.productName, size: it.size,
      quantity: it.qty, unit_price: Number(it.editedPrice) || it.unitPrice,
      price_mode: it.priceMode === 'tarjeta' ? 'tarjeta' : 'normal',
    }))
    const saleData = {
      id: 0, sale_number: 'PRÁCTICA', created_at: new Date().toISOString(),
      client_name: selectedClient?.name || '', seller_name: seller, items,
      subtotal, discount: discountAmt, discount_type: discountType, discount_value: Number(discount) || 0,
      total, payment_method: splitPayment ? 'Múltiple' : paymentMethod,
      installments: splitPayment ? 1 : installments,
      amount_received: isCash ? receivedAmt : (isTransfer ? transferReceivedAmt : 0), change_given: isCash ? changeAmt : 0,
      is_training: 1,
    }
    try { await api.training.sale({ items, client_name: saleData.client_name, seller_name: seller, total, payment_method: saleData.payment_method }) } catch {}
    setLastSale(saleData); setLastSalePoints(null)
    clearCart(); setPay(defaultPayMethod); setInstallments(1)
    toast.success('Venta de PRÁCTICA registrada (no afecta datos reales)', { duration: 2500 })
    return saleData
  }

  const completeSale = async (afipData = null, { mpPaymentId = '' } = {}) => {
    if (cart.length === 0) return toast.error('El carrito está vacío')
    if (!splitPayment && !paymentMethod) return toast.error('Elegí un medio de pago') // v3.4.1
    if (splitPayment && Math.abs(splitRemaining) > 0.01)
      return toast.error(`Falta asignar ${formatCurrency(Math.abs(splitRemaining))} en medios de pago`)
    // En modo entrenamiento la venta es de práctica: nunca toca datos reales.
    if (trainingMode) return completePracticeSale()
    setCompleting(true)
    try {
      const paymentsPayload = splitPayment ? splitRows.map(r => ({
        paymentMethod: r.method,
        amount: r.base,
        installments: r.installments || 1,
        surchargeRate: r.rate,
        surchargeAmount: r.surAmt,
        finalAmount: r.final,
      })) : undefined
      const result = await api.sales.create({
        clientId: selectedClient?.id || null,
        items: cart.map(it => ({
          productId: it.productId,
          productName: it.editedName || it.productName,
          size: it.size,
          quantity: it.qty,
          unitPrice: Number(it.editedPrice) || it.unitPrice,
          unitCost: it.unitCost,
          priceMode: it.priceMode === 'tarjeta' ? 'tarjeta' : 'normal',
        })),
        total,
        subtotal,
        subtotalSinRecargo: net, // base de puntos: productos - descuentos, ANTES del recargo por medio de pago
        discount: discountAmt,
        discountType,
        discountValue: Number(discount) || 0,
        amountReceived: isCash ? receivedAmt : (isTransfer ? transferReceivedAmt : 0),
        changeGiven: isCash ? changeAmt : 0,
        pointsRedeemed: redeemPoints && canRedeem ? Math.ceil(pointsDiscount / (pointsCfg.value || 1)) : 0,
        paymentMethod: splitPayment ? 'Múltiple' : paymentMethod,
        notes: '',
        installments: splitPayment ? 1 : installments,
        surchargeRate: splitPayment ? 0 : surchargeRate,
        voucherType,
        sellerName: seller,
        sucursalId,
        cae:         afipData?.cae       || '',
        caeFchVto:   afipData?.caeFchVto || '',
        tipoCbte:    afipData?.tipoComprobante || 0,
        cbteNro:     afipData?.cbteNro   || 0,
        ptoVenta:    afipData?.ptoVenta  || 0,
        docTipo:     afipData?.docTipo   || 99,
        docNro:      afipData?.docNro    || '0',
        payments:    paymentsPayload,
        mpPaymentId: mpPaymentId || '',
        priceList:   activeList,
        promoDiscount,
        promoApplied,
      })
      const saleId = typeof result === 'object' ? result.saleId : result
      const saleData = await api.sales.get(saleId)
      // Mark voucher as used if applied
      if (valeCode) {
        try { await api.vouchers.use({ code: valeCode, sale_id: saleId }) }
        catch { toast.warning('Venta registrada. El vale no pudo marcarse como usado — verificarlo en Vales.') }
      }
      setLastSale(saleData)
      // Track points for ticket. Usa el valor autoritativo del backend (calculado
      // sobre el precio sin recargo) y muestra la base en el ticket.
      if (pointsCfg.enabled && selectedClient) {
        const earned = (result && typeof result === 'object' && result.earnedPoints != null)
          ? result.earnedPoints
          : Math.floor(net / pointsCfg.perPesos)
        const [updatedClient, pStatus] = await Promise.all([
          api.clients.get(selectedClient.id).catch(() => null),
          api.points.status({ clientId: selectedClient.id }).catch(() => null),
        ])
        setLastSalePoints({
          enabled: true,
          earned,
          base: net,
          total: updatedClient?.points ?? (selectedClient.points + earned),
          value: pointsCfg.value,
          minRedeem: pointsCfg.minRedeem,
          expiringSoon: pStatus?.expiringSoon || false,
          expiresAt: pStatus?.expiresAt || null,
          expiringPts: pStatus?.expiringSoon ? pStatus.active : 0,
        })
      } else {
        setLastSalePoints(null)
      }
      clearCart() // also resets splitPayment state
      setPay(defaultPayMethod)
      setInstallments(1)
      const num = saleData?.sale_number || `#${saleId}`
      const caeInfo = afipData?.cae ? ` · CAE: ${afipData.cae.substring(0,8)}...` : ''
      toast.success(`Venta ${num} registrada${caeInfo} — ${formatCurrency(total)}`)
      return saleData
    } catch (e) {
      toast.error(e.message || 'Error al registrar venta')
      return null
    } finally {
      setCompleting(false)
    }
  }

  const closeFacturaModal = () => {
    if (facturando) return
    setFacturaModal(false)
    setFacturaSuccess(null)
    setFacturaAfipError('')
    setPostEmailInput('')
    setPostPhoneInput('')
  }

  const handleFacturar = async () => {
    if (cart.length === 0) return toast.error('El carrito está vacío')
    if (trainingMode) return toast.error('En modo entrenamiento no se emiten facturas. Usá INGRESAR para practicar.')
    setFacturaAfipError('')
    setFacturaSuccess(null)
    let cf = condFiscal
    try {
      const status = await api.afip.status()
      cf = status.condFiscal || 'RI'
      setCondFiscal(cf)
    } catch {}
    const tipoCbte = cf === 'MONO' ? 11 : 6
    setFacturaForm({ tipoCbte, docTipo: 99, docNro: '', condFiscalReceptor: 'CF' })
    setFacturaModal(true)
  }

  const confirmFactura = async () => {
    setFacturando(true)
    setFacturaAfipError('')
    // Capture client info before completeSale clears the cart/client
    const clientEmail = selectedClient?.email || ''
    const clientPhone = selectedClient?.phone || ''
    try {
      const res = await api.afip.generarCAE({
        tipoComprobante: facturaForm.tipoCbte,
        docTipo: facturaForm.docTipo,
        docNro: facturaForm.docNro || '0',
        importe: total,
        condFiscalReceptor: facturaForm.condFiscalReceptor || 'CF',
      })
      if (!res.ok) {
        setFacturaAfipError(res.error || 'Error desconocido de AFIP')
        return
      }
      const completedSale = await completeSale(res)
      if (completedSale) {
        setPostEmailInput(clientEmail)
        setPostPhoneInput(clientPhone)
        setFacturaSuccess({ afip: res, sale: completedSale })
      }
    } catch (e) {
      setFacturaAfipError(e.message || 'Error al conectar con AFIP')
    } finally {
      setFacturando(false)
    }
  }

  const continueAsContingencia = async () => {
    closeFacturaModal()
    await completeSale(null)
    toast.warning('Venta registrada sin CAE (contingencia AFIP)')
  }

  const stopMpPolling = () => {
    if (mpPollingRef.current) { clearInterval(mpPollingRef.current); mpPollingRef.current = null }
    if (mpTimerRef.current)   { clearInterval(mpTimerRef.current);   mpTimerRef.current = null }
  }

  const cancelMpModal = () => {
    stopMpPolling()
    setMpModal(false)
    setMpSuccess(null)
    setMpError('')
    setMpTimeLeft(300)
    setMpOrderId(null)
  }

  const startMpPolling = (orderId) => {
    stopMpPolling()
    setMpError('')

    // Countdown — cancels the MP order on timeout
    mpTimerRef.current = setInterval(() => {
      setMpTimeLeft(t => {
        if (t <= 1) {
          stopMpPolling()
          setMpError('Tiempo de espera agotado. La orden fue cancelada.')
          api.mp.cancelOrder({ orderId }).catch(() => {})
          return 0
        }
        return t - 1
      })
    }, 1000)

    // Poll GET /v1/orders/{orderId} every 3 seconds
    mpPollingRef.current = setInterval(async () => {
      try {
        const res = await api.mp.pollOrder({ orderId })
        if (!res.ok) return
        if (res.paid && res.payment) {
          stopMpPolling()
          playBeep()
          setMpSuccess(res.payment)
        } else if (res.expired) {
          stopMpPolling()
          setMpError('La orden expiró. Generá una nueva con el botón Reintentar.')
        } else if (res.canceled) {
          stopMpPolling()
          setMpError('El pago fue cancelado. Podés generar una nueva orden.')
        }
      } catch {}
    }, 3000)
  }

  const handleMpPaymentConfirmed = async (payment) => {
    const clientEmail = selectedClient?.email || ''
    const clientPhone = selectedClient?.phone || ''
    cancelMpModal()
    const saleData = await completeSale(null, { mpPaymentId: String(payment.id) })
    if (saleData) {
      setPostSaleEmail(clientEmail)
      setPostSalePhone(clientPhone)
      setPostSaleModal(saleData)
    }
  }

  const handleIngresar = async () => {
    const clientEmail = selectedClient?.email || ''
    const clientPhone = selectedClient?.phone || ''

    // Intercept MP QR flow (en modo entrenamiento no se cobra por MP: va a práctica)
    if (!trainingMode && !splitPayment && paymentMethod === 'Mercado Pago QR') {
      if (cart.length === 0) return toast.error('El carrito está vacío')

      // Check POS is configured
      const posConfig = await api.mp.getPos()
      if (!posConfig?.external_id) {
        return toast.error('Configurá el punto de venta de Mercado Pago en Configuración → Mercado Pago')
      }

      // Create order via POST /v1/orders with exact amount
      const orderRes = await api.mp.createOrder({
        amount: total,
        externalReference: `DELPA-${Date.now()}`,
      })
      if (!orderRes?.ok) {
        return toast.error(`Error al crear orden MP: ${orderRes?.error || 'Error desconocido'}`)
      }

      const orderId = orderRes.order_id
      setMpOrderId(orderId)
      setMpPendingAmount(total)
      setMpTimeLeft(300)
      setMpSuccess(null)
      setMpError('')
      setMpModal(true)
      startMpPolling(orderId)
      return
    }

    const saleData = await completeSale(null)
    if (saleData) {
      setPostSaleEmail(clientEmail)
      setPostSalePhone(clientPhone)
      setPostSaleModal(saleData)
    }
  }

  const handleSendTicketEmail = async () => {
    const email = postSaleEmail.trim()
    if (!email || !postSaleModal) return
    setPostSaleEmailSending(true)
    try {
      const res = await api.email.sendTicket({ saleId: postSaleModal.id, toEmail: email })
      if (res.ok) toast.success('Ticket enviado por email')
      else toast.error(res.error || 'Error al enviar email')
    } catch (e) {
      toast.error(e.message || 'Error al enviar email')
    } finally {
      setPostSaleEmailSending(false)
    }
  }

  const handleSendTicketWhatsApp = async () => {
    const phone = postSalePhone.trim()
    if (!phone || !postSaleModal) return
    let digits = phone.replace(/\D/g, '')
    if (!digits.startsWith('549')) {
      if (digits.startsWith('54'))      digits = '549' + digits.slice(2)
      else if (digits.startsWith('0'))  digits = '549' + digits.slice(1)
      else                              digits = '549' + digits
    }
    const bizName = biz.business_name || 'DELPA'
    const clientName = postSaleModal.client_name || 'cliente'
    const msg = `Hola ${clientName}, te enviamos el ticket de tu compra en ${bizName} por ${formatCurrency(postSaleModal.total)}.`
    try {
      const res = await api.email.saveTicketPDF(postSaleModal.id)
      if (res.ok) {
        await api.shell.openPath(res.path)
        toast.info('PDF guardado en Descargas. Adjuntalo en WhatsApp.')
      }
    } catch {}
    api.shell.openExternal(`https://wa.me/${digits}?text=${encodeURIComponent(msg)}`)
  }

  const handleSendEmail = async () => {
    const email = postEmailInput.trim()
    if (!email || !facturaSuccess) return
    setSendingEmail(true)
    try {
      const res = await api.email.sendSaleInvoice({ saleId: facturaSuccess.sale.id, toEmail: email })
      if (res.ok) toast.success('Factura enviada por email')
      else toast.error(res.error || 'Error al enviar email')
    } catch (e) {
      toast.error(e.message || 'Error al enviar email')
    } finally {
      setSendingEmail(false)
    }
  }

  const handleSendWhatsApp = () => {
    const phone = postPhoneInput.trim()
    if (!phone || !facturaSuccess) return
    let digits = phone.replace(/\D/g, '')
    if (!digits.startsWith('549')) {
      if (digits.startsWith('54')) digits = '549' + digits.slice(2)
      else if (digits.startsWith('0')) digits = '549' + digits.slice(1)
      else digits = '549' + digits
    }
    const { afip, sale } = facturaSuccess
    const tipoLabel = afip.tipoComprobante === 11 ? 'Factura C' : afip.tipoComprobante === 6 ? 'Factura B' : 'Factura A'
    const cbteNum = `${String(afip.ptoVenta).padStart(4,'0')}-${String(afip.cbteNro).padStart(8,'0')}`
    const bizName = biz.business_name || 'DELPA'
    const clientName = sale.client_name || 'cliente'
    const msg = `Hola ${clientName}, te enviamos tu ${tipoLabel} N° ${cbteNum} de ${bizName} por ${formatCurrency(sale.total)}. CAE: ${afip.cae}`
    api.shell.openExternal(`https://wa.me/${digits}?text=${encodeURIComponent(msg)}`)
  }

  const importTnOrder = async (tnOrderId) => {
    setTnImporting(tnOrderId)
    try {
      const res = await api.tn.importOrder(tnOrderId)
      if (res.ok) {
        toast.success(`Pedido #${tnOrderId} importado · stock descontado`)
        if (res.lowStock?.length) {
          toast.warning(`Importado con advertencias — sin stock suficiente: ${res.lowStock.join(', ')}`, { duration: 7000 })
        }
        if (res.notFound?.length) {
          toast.warning(`Stock no descontado para: ${res.notFound.join(', ')} — producto no encontrado en DELPA`, { duration: 6000 })
        }
        loadTnOrders()
      } else if (res.alreadyImported) {
        toast.error(`Esta orden ya fue importada el ${formatDateTime(res.importedAt)}. El stock ya fue descontado.`, { duration: 6000 })
        loadTnOrders()
      } else toast.error(res.error || 'Error al importar')
    } catch (e) { toast.error(e.message || 'Error') }
    finally { setTnImporting(null) }
  }

  // Abre el pedido importado en el módulo Pedidos de DELPA
  const viewInDelpa = (localOrderId) => {
    navigate('/pedidos', { state: { focusOrderId: localOrderId } })
  }

  // Órdenes migradas del historial: por si el dueño sabe que en realidad no se procesó,
  // la desmarca para poder importarla de nuevo (con la advertencia correspondiente).
  const unmarkTnOrder = async (order) => {
    if (!window.confirm(`¿Estás segura? Esto va a permitir importar la orden #${order.number} de nuevo e intentará descontar el stock otra vez.`)) return
    setTnUnmarking(order.id)
    try {
      const res = await api.tn.unmarkImported(order.localOrderId)
      if (res.ok) { toast.success(`Orden #${order.number} marcada como NO importada`); loadTnOrders() }
      else toast.error(res.error || 'Error')
    } catch (e) { toast.error(e.message || 'Error') }
    finally { setTnUnmarking(null) }
  }

  const openVoidModal = (s) => {
    const saleDate = new Date(s.created_at).toDateString()
    const today = new Date().toDateString()
    if (saleDate !== today) {
      toast.error('Solo se pueden anular ventas del día actual')
      return
    }
    setVoidModal(s)
    setVoidReason('')
  }

  const confirmVoid = async () => {
    if (!voidReason.trim()) return toast.error('El motivo de anulación es obligatorio')
    setVoiding(true)
    try {
      await api.sales.void(voidModal.id, voidReason)
      toast.success('Venta anulada y stock restaurado')
      setVoidModal(null)
      loadHistory()
    } catch (e) { toast.error(e.message) }
    finally { setVoiding(false) }
  }

  // Foco automático en "Monto recibido $" al seleccionar Efectivo
  useEffect(() => {
    if (!splitPayment && paymentMethod === 'Efectivo') {
      const t = setTimeout(() => receivedRef.current?.focus(), 60)
      return () => clearTimeout(t)
    }
  }, [paymentMethod, splitPayment])

  // Precargar el total en "Monto recibido" al pasar a Transferencia (editable luego).
  useEffect(() => {
    if (isTransfer && transferReceived === '') {
      setTransferReceived(total > 0 ? String(Math.round(total * 100) / 100) : '')
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isTransfer])

  useEffect(() => {
    const handler = (e) => {
      if (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA' || e.target.tagName === 'SELECT') {
        if (e.key === 'Escape') { e.target.blur(); setSelectedProduct(null); setShowResults(false) }
        return
      }
      if (e.key === 'F4') { e.preventDefault(); if (tab === 'nueva') completeSale() }
      if (e.key === 'F10') { e.preventDefault(); clearCart() }
      if (e.key === 'F12') { e.preventDefault(); setTab('nueva'); setTimeout(() => searchRef.current?.focus(), 50) }
    }
    window.addEventListener('keydown', handler)
    return () => window.removeEventListener('keydown', handler)
  }, [tab, cart, paymentMethod, installments, discount, discountType, amountReceived, selectedClient, voucherType, seller])

  // ── Filas del módulo de cambios (multi-producto) ──────────────────────────────
  const newExchRow = () => ({ id: ++exchRowSeq.current, query: '', results: [], product: null, size: null, customSize: '', qty: 1, price: 0 })

  const patchExchRow = (side, id, patch) => {
    const setter = side === 'return' ? setExchReturnRows : setExchNewRows
    setter(rows => rows.map(r => (r.id === id ? { ...r, ...patch } : r)))
  }
  const addExchRow = (side) => {
    const setter = side === 'return' ? setExchReturnRows : setExchNewRows
    setter(rows => [...rows, newExchRow()])
  }
  const removeExchRow = (side, id) => {
    const setter = side === 'return' ? setExchReturnRows : setExchNewRows
    setter(rows => (rows.length <= 1 ? rows : rows.filter(r => r.id !== id)))
  }
  const searchExchRow = (side, id, q) => {
    patchExchRow(side, id, { query: q, product: null, size: null, customSize: '' })
    const key = side + ':' + id
    clearTimeout(exchRowTimers.current[key])
    if (q.trim().length < 2) { patchExchRow(side, id, { results: [] }); return }
    exchRowTimers.current[key] = setTimeout(async () => {
      try { patchExchRow(side, id, { results: (await api.products.search(q)) || [] }) } catch {}
    }, 280)
  }
  const selectExchRowProduct = async (side, id, product, presetSize = null) => {
    let full = product
    try { const f = await api.products.get(product.id); if (f) full = f } catch {}
    patchExchRow(side, id, { product: full, query: full.name, results: [], size: presetSize, customSize: '', price: Number(full.price) || 0 })
  }
  const scanExchRow = async (side, id, code) => {
    const c = (code || '').trim()
    if (c.length < 3) return
    try {
      const result = await api.products.searchByBarcode(c)
      if (!result) { playBeep('error'); toast.error('Código no encontrado'); return }
      if (side === 'new' && result.matchedSize && result.matchedStock === 0) {
        playBeep('error'); toast.error(`Sin stock: ${result.name} T.${result.matchedSize}`); return
      }
      await selectExchRowProduct(side, id, result, result.matchedSize || null)
      playBeep('success')
    } catch { playBeep('error') }
  }

  const rowSubtotal = r => (Number(r.qty) || 0) * (Number(r.price) || 0)
  const exchReturnTotal = exchReturnRows.reduce((s, r) => s + rowSubtotal(r), 0)
  const exchNewTotal = exchNewRows.reduce((s, r) => s + rowSubtotal(r), 0)
  const exchDiff = exchNewTotal - exchReturnTotal
  // Recargo por medio de pago sobre la diferencia (solo cuando la clienta abona)
  const exchSurchargeRate = exchDiff > 0 ? (surcharges[getSurchargeKey(exchPayMethod, exchInstallments)] ?? 0) : 0
  const exchSurchargeAmt = exchDiff > 0 ? Math.round(exchDiff * exchSurchargeRate / 100) : 0
  const exchTotalToPay = exchDiff + exchSurchargeAmt

  const openExchangeModal = () => {
    exchRowSeq.current = 0
    setExchReturnRows([newExchRow()])
    setExchNewRows([newExchRow()])
    setExchClient(null); setExchClientSearch(''); setExchClientResults([])
    setExchPayMethod('Efectivo'); setExchInstallments(1); setExchRefundMode('cash'); setExchNotes(''); setExchProcessing(false)
    setExchTicketNum(''); setExchTicketMsg(null)
    setExchangeModal(true)
  }

  const confirmExchange = async () => {
    const returnedItems = exchReturnRows
      .filter(r => r.product && (r.customSize.trim() || r.size) && Number(r.qty) > 0)
      .map(r => ({ productId: r.product.id, productName: r.product.name, size: r.customSize.trim() || r.size, color: r.product.color || '', qty: Number(r.qty), price: Number(r.price) || 0 }))
    const newItems = exchNewRows
      .filter(r => r.product && r.size && Number(r.qty) > 0)
      .map(r => ({ productId: r.product.id, productName: r.product.name, size: r.size, color: r.product.color || '', qty: Number(r.qty), price: Number(r.price) || 0 }))
    if (returnedItems.length === 0) return toast.error('Agregá al menos un producto devuelto con talle')
    if (newItems.length === 0) return toast.error('Agregá al menos un producto nuevo con talle')
    setExchProcessing(true)
    try {
      const diff = newItems.reduce((s, i) => s + i.qty * i.price, 0) - returnedItems.reduce((s, i) => s + i.qty * i.price, 0)
      const res = await api.exchanges.create({
        clientId: exchClient?.id || null,
        clientName: exchClient?.name || '',
        returnedItems, newItems,
        resolution: diff < 0 ? exchRefundMode : 'paid',
        paymentMethod: exchPayMethod,
        surchargeRate: diff > 0 ? exchSurchargeRate : 0,
        notes: exchNotes,
        sellerName: seller || '',
      })
      if (res?.ok === false) { toast.error(res.error || 'Error al registrar cambio'); return }
      // Si se usó un ticket de cambio válido, marcarlo como usado.
      if (exchTicketNum.trim() && exchTicketMsg?.ok) {
        api.changeTickets.markUsed({ number: exchTicketNum.trim() }).catch(() => {})
      }
      toast.success('Cambio registrado correctamente')
      printChangeTicket({
        created_at: new Date().toISOString(),
        client_name: exchClient?.name || '',
        items: newItems.map(i => ({ product_name: i.productName, size: i.size, quantity: i.qty, color: i.color })),
        returned_items: returnedItems.map(i => ({ product_name: i.productName, size: i.size, quantity: i.qty, color: i.color })),
        difference: diff,
        surcharge_rate: diff > 0 ? exchSurchargeRate : 0,
        surcharge_amount: diff > 0 ? exchSurchargeAmt : 0,
      }, biz)
      setExchangeModal(false)
    } catch (e) { toast.error(e.message || 'Error al registrar cambio') }
    finally { setExchProcessing(false) }
  }

  const renderExchSide = (side) => {
    const isReturn = side === 'return'
    const rows = isReturn ? exchReturnRows : exchNewRows
    const total = isReturn ? exchReturnTotal : exchNewTotal
    return (
      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <label className={cn(labelCls, 'mb-0', isReturn ? 'text-blue-300' : 'text-green-300')}>
            {isReturn ? 'Productos que devuelve' : 'Productos que se lleva'}
          </label>
          <button onClick={() => addExchRow(side)}
            className="no-drag flex items-center gap-1 text-xs text-accent hover:text-white px-2 py-1 rounded-lg border border-border hover:border-zinc-500 transition-colors">
            <Plus size={12} /> Agregar
          </button>
        </div>

        {rows.map(row => {
          const sizes = row.product?.sizes || []
          const shownSizes = isReturn ? sizes : sizes.filter(s => s.stock > 0)
          return (
            <div key={row.id} className="bg-[#0a0a0a] border border-border rounded-lg p-2 space-y-2">
              <div className="flex items-start gap-2">
                <div className="relative flex-1">
                  <input
                    value={row.query}
                    onChange={e => searchExchRow(side, row.id, e.target.value)}
                    onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); scanExchRow(side, row.id, row.query) } }}
                    onBlur={() => setTimeout(() => patchExchRow(side, row.id, { results: [] }), 150)}
                    placeholder="Buscar o escanear código..."
                    className={inputCls + ' text-sm'} />
                  <AnimatePresence>
                    {row.results.length > 0 && !row.product && (
                      <motion.div initial={{ opacity: 0, y: -4 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }}
                        className="absolute top-full left-0 right-0 mt-1 bg-card border border-border rounded-xl overflow-hidden z-30 shadow-xl max-h-56 overflow-y-auto">
                        {row.results.slice(0, 6).map(p => (
                          <button key={p.id} onMouseDown={() => selectExchRowProduct(side, row.id, p)}
                            className="w-full flex items-center justify-between px-3 py-2 hover:bg-white/5 text-left">
                            <span className="text-xs text-white">{p.name}{p.color ? ` · ${p.color}` : ''}</span>
                            <span className="text-xs text-zinc-500">{formatCurrency(p.price)}</span>
                          </button>
                        ))}
                      </motion.div>
                    )}
                  </AnimatePresence>
                </div>
                <button onClick={() => removeExchRow(side, row.id)} title="Quitar fila"
                  className="no-drag p-2 text-zinc-600 hover:text-red-400 transition-colors"><Trash2 size={14} /></button>
              </div>

              {row.product && (
                <>
                  <div className="flex flex-wrap items-center gap-1">
                    {row.product.color && <span className="text-[11px] text-zinc-500 mr-1">{row.product.color}</span>}
                    {shownSizes.length === 0 && !isReturn
                      ? <span className="text-xs text-red-400 italic">Sin stock en ningún talle</span>
                      : shownSizes.map(s => (
                        <button key={s.size} onClick={() => patchExchRow(side, row.id, { size: s.size, customSize: '' })}
                          className={cn('px-2 py-0.5 rounded text-xs border transition-colors',
                            row.size === s.size && !row.customSize ? 'border-accent bg-accent/10 text-accent' : 'border-border text-zinc-400 hover:border-zinc-500')}>
                          {s.size} <span className="text-zinc-600">({s.stock})</span>
                        </button>
                      ))}
                    {isReturn && (
                      <input value={row.customSize}
                        onChange={e => patchExchRow(side, row.id, { customSize: e.target.value, size: null })}
                        placeholder="Otro talle"
                        className="w-24 px-2 py-0.5 text-xs rounded bg-zinc-900 border border-border text-white placeholder-zinc-600 focus:outline-none focus:border-accent" />
                    )}
                  </div>
                  <div className="flex items-center gap-3 text-xs">
                    <span className="text-zinc-500">Cant.</span>
                    <input type="number" min="1" value={row.qty}
                      onChange={e => patchExchRow(side, row.id, { qty: e.target.value })}
                      className="w-16 px-2 py-1 rounded bg-zinc-900 border border-border text-white focus:outline-none focus:border-accent" />
                    <span className="text-zinc-500">Precio</span>
                    <input type="number" min="0" step="0.01" value={row.price}
                      onChange={e => patchExchRow(side, row.id, { price: e.target.value })}
                      className="w-24 px-2 py-1 rounded bg-zinc-900 border border-border text-white focus:outline-none focus:border-accent" />
                    <span className="ml-auto text-zinc-300">{formatCurrency(rowSubtotal(row))}</span>
                  </div>
                </>
              )}
            </div>
          )
        })}

        <div className="flex justify-between text-xs pt-1 border-t border-border/60">
          <span className="text-zinc-500 uppercase tracking-wider">Subtotal {isReturn ? 'devuelto' : 'nuevo'}</span>
          <span className={cn('font-semibold tabular-nums', isReturn ? 'text-blue-300' : 'text-green-300')}>{formatCurrency(total)}</span>
        </div>
      </div>
    )
  }

  const openReturnModal = () => {
    setRetSaleSearch(''); setRetSaleData(null); setRetSelectedItems(new Set())
    setRetReason(''); setRetResolution('cash'); setRetProcessing(false); setRetSaleLoading(false)
    setReturnModal(true)
  }

  const searchReturnSale = async () => {
    const q = retSaleSearch.trim()
    if (!q) return
    setRetSaleLoading(true)
    try {
      const numMatch = q.match(/\d+/)
      if (!numMatch) { toast.error('Ingresá el número de venta'); return }
      const sale = await api.sales.get(Number(numMatch[0]))
      if (!sale) { toast.error('Venta no encontrada'); return }
      if (sale.voided) { toast.error('La venta está anulada'); return }
      setRetSaleData(sale)
      setRetSelectedItems(new Set())
    } catch { toast.error('Venta no encontrada') }
    finally { setRetSaleLoading(false) }
  }

  const toggleRetItem = (idx) =>
    setRetSelectedItems(prev => {
      const next = new Set(prev)
      if (next.has(idx)) next.delete(idx); else next.add(idx)
      return next
    })

  const confirmReturn = async () => {
    if (!retSaleData) return toast.error('Buscá una venta primero')
    if (retSelectedItems.size === 0) return toast.error('Seleccioná al menos un producto')
    if (!retReason.trim()) return toast.error('El motivo es obligatorio')
    setRetProcessing(true)
    try {
      const items = [...retSelectedItems].map(i => {
        const it = retSaleData.items[i]
        return { productId: it.product_id, size: it.size, quantity: it.quantity, unitPrice: it.unit_price }
      })
      await api.returns.create({
        saleId: retSaleData.id,
        clientId: retSaleData.client_id || null,
        items,
        reason: retReason,
        resolution: retResolution,
      })
      toast.success('Devolución registrada')
      setReturnModal(false)
    } catch (e) { toast.error(e.message || 'Error al registrar devolución') }
    finally { setRetProcessing(false) }
  }

  const inputCls = 'input-field w-full bg-[#0a0a0a] border border-border rounded-lg px-3 py-2 text-sm text-white placeholder-zinc-600 no-drag'

  // Filtro por talle del buscador de ventas: solo productos con stock en ese talle.
  const sizeMatches = (s) => String(s).toUpperCase() === sizeFilter.trim().toUpperCase()
  const visibleResults = sizeFilter.trim()
    ? results.filter(p => (p.sizes || []).some(s => sizeMatches(s.size) && s.stock > 0))
    : results
  const labelCls = 'text-xs text-zinc-500 uppercase tracking-wider mb-1.5 block'

  // Loading cashbox check
  if (cashboxOpen === null) {
    return (
      <div className="h-full flex items-center justify-center">
        <div className="w-5 h-5 border-2 border-accent border-t-transparent rounded-full animate-spin" />
      </div>
    )
  }

  // Cashbox guard
  if (!cashboxOpen) {
    return (
      <div className="h-full flex items-center justify-center p-8">
        <motion.div
          initial={{ opacity: 0, scale: 0.95 }} animate={{ opacity: 1, scale: 1 }}
          className="bg-card border border-amber-500/30 rounded-2xl p-8 max-w-md w-full text-center space-y-5"
        >
          <div className="w-16 h-16 rounded-full bg-amber-500/10 flex items-center justify-center mx-auto">
            <Wallet size={28} className="text-amber-400" />
          </div>
          <div>
            <h2 className="text-lg font-bold text-white mb-2">Caja no abierta</h2>
            <p className="text-sm text-zinc-400">Debés abrir la caja antes de registrar ventas. Las ventas sin caja no quedan registradas correctamente.</p>
          </div>
          <button
            onClick={() => navigate('/caja')}
            className="btn-primary no-drag w-full py-3 rounded-xl text-sm font-bold flex items-center justify-center gap-2"
          >
            <Wallet size={16} /> Ir a Caja → Abrir
          </button>
        </motion.div>
      </div>
    )
  }

  return (
    <div className="h-full flex flex-col">
      {/* Tabs */}
      <div className="flex items-center justify-between border-b border-[#252525] px-6 pt-4 shrink-0">
        <div className="flex">
          {[
            { id: 'nueva', label: 'Nueva venta' },
            { id: 'historial', label: 'Historial' },
            ...(tnConnected ? [{ id: 'pedidos-web', label: 'Pedidos web', icon: Store }] : []),
          ].map(({ id, label, icon: Icon }) => (
            <button key={id} onClick={() => setTab(id)}
              className={cn('flex items-center gap-1.5 px-4 py-2 text-sm font-medium transition-colors border-b-2 -mb-px',
                tab === id ? 'border-accent text-accent' : 'border-transparent text-zinc-500 hover:text-zinc-300')}>
              {Icon && <Icon size={13} />}
              {label}
            </button>
          ))}
        </div>
        <HelpTip text={TOOLTIPS.pausar} side="bottom">
        <button data-tour="ventas-pausar" onClick={() => { loadPaused(); setPauseModal(true) }}
          className="no-drag mb-1.5 flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#252525] text-zinc-400 hover:text-white hover:border-accent/50 transition-colors text-xs">
          <Pause size={13} /> Pausar venta
          {pausedSales.length > 0 && (
            <span className="ml-0.5 min-w-[18px] h-[18px] px-1 rounded-full bg-accent text-white text-[10px] font-bold flex items-center justify-center">{pausedSales.length}</span>
          )}
        </button>
        </HelpTip>
        <button onClick={() => window.dispatchEvent(new CustomEvent('tour:start', { detail: { module: 'ventas' } }))}
          title="Ayuda de Ventas"
          className="no-drag mb-1.5 flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-[#252525] text-zinc-400 hover:text-white hover:border-accent/50 transition-colors text-xs">
          ❓ Ayuda
        </button>
      </div>

      {tab === 'nueva' ? (
        <div className="flex flex-col flex-1 overflow-hidden">
          {restoreBanner && (
            <div className="shrink-0 flex items-center justify-between gap-3 bg-accent/10 border-b border-accent/30 px-6 py-2.5">
              <span className="text-sm text-white flex items-center gap-2">
                <ShoppingCart size={15} className="text-accent" />
                🛒 Carrito restaurado — tenías {restoreBanner.count} producto{restoreBanner.count !== 1 ? 's' : ''} cargado{restoreBanner.count !== 1 ? 's' : ''}
              </span>
              <button onClick={() => setRestoreBanner(null)} className="text-zinc-400 hover:text-white no-drag shrink-0"><X size={16} /></button>
            </div>
          )}
          <div className="flex flex-1 overflow-hidden">
          {/* LEFT: Cart */}
          <div data-tour="ventas-carrito" className="flex flex-col w-[55%] border-r border-[#252525] overflow-hidden">
            <div className="p-4 space-y-3 border-b border-[#252525] shrink-0">
              {/* Product search + talle */}
              <div data-tour="ventas-buscador" className="flex gap-2">
                <div className="relative flex-1">
                  <Search size={17} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-accent" />
                  <input ref={searchRef} value={query}
                    onChange={e => {
                      const v = e.target.value
                      setQuery(v)
                      // Si el vendedor edita la búsqueda, soltamos la selección previa para
                      // volver a habilitar el dropdown (que nunca convive con el selector de talles).
                      if (selectedProduct && v !== selectedProduct.name) { setSelectedProduct(null); setSelectedSize(null) }
                    }}
                    placeholder="F12 · Buscar producto por nombre o código de barras..."
                    className="input-field w-full bg-[#181818] border border-[#252525] focus:border-accent rounded-xl pl-10 pr-3 py-3 text-base text-white placeholder-zinc-600 no-drag"
                    onFocus={() => !selectedProduct && visibleResults.length > 0 && setShowResults(true)}
                    onBlur={() => setTimeout(() => setShowResults(false), 150)}
                    autoFocus
                  />
                  <AnimatePresence>
                    {showResults && !selectedProduct && visibleResults.length > 0 && (
                      <motion.div
                        initial={{ opacity: 0, y: -4 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -4 }}
                        className="absolute top-full left-0 right-0 mt-1 bg-card border border-border rounded-xl overflow-y-auto max-h-72 z-20 shadow-2xl"
                      >
                        {visibleResults.map(p => {
                          const szStock = sizeFilter.trim()
                            ? (p.sizes || []).find(s => sizeMatches(s.size))?.stock
                            : null
                          return (
                            <button key={p.id} onMouseDown={() => selectProduct(p)}
                              className="w-full flex items-center justify-between px-4 py-2.5 hover:bg-white/5 text-left transition-colors">
                              <div>
                                <p className="text-sm text-white">{p.name}</p>
                                <p className="text-xs text-zinc-500">{p.brand} {p.color && `· ${p.color}`}</p>
                              </div>
                              <div className="text-right shrink-0 ml-4">
                                <p className="text-sm font-medium text-white">{formatCurrency(p.price)}</p>
                                <p className="text-xs text-zinc-500">
                                  {szStock != null
                                    ? `${szStock} en T.${sizeFilter.trim()}`
                                    : `${p.sizes?.reduce((s, x) => s + x.stock, 0)} ud.`}
                                </p>
                              </div>
                            </button>
                          )
                        })}
                      </motion.div>
                    )}
                  </AnimatePresence>
                </div>
                <div className="relative w-32 shrink-0">
                  <input value={sizeFilter} onChange={e => setSizeFilter(e.target.value)}
                    placeholder="Talle"
                    className={`${inputCls} pl-9 pr-6`}
                  />
                  <Ruler size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-zinc-500 pointer-events-none" />
                  {sizeFilter && (
                    <button onClick={() => setSizeFilter('')}
                      className="absolute right-2 top-1/2 -translate-y-1/2 text-zinc-500 hover:text-white no-drag">
                      <X size={13} />
                    </button>
                  )}
                </div>
              </div>

              {/* Size & qty selector */}
              {selectedProduct && (
                <motion.div initial={{ opacity: 0, y: -4 }} animate={{ opacity: 1, y: 0 }}
                  className="bg-[#0a0a0a] border border-accent/20 rounded-xl p-3 space-y-2">
                  <div className="flex items-center justify-between">
                    <p className="text-sm font-medium text-white truncate">{selectedProduct.name}</p>
                    <p className="text-sm font-bold text-accent shrink-0 ml-2">{formatCurrency(selectedProduct.price)}</p>
                  </div>
                  {(selectedProduct.no_sizes || (selectedProduct.sizes?.length === 1 && !hasRealSize(selectedProduct.sizes[0]?.size))) ? (
                    // Talle único / N/A → sin grilla de talles, solo el stock disponible.
                    <div className="flex items-center gap-2 text-xs">
                      <span className="text-zinc-500 uppercase tracking-wider">Talle único</span>
                      <span className="px-2 py-0.5 rounded-full bg-black/30 text-zinc-200 font-mono">
                        {selectedProduct.sizes?.[0]?.stock ?? 0} en stock
                      </span>
                    </div>
                  ) : (
                  <div className="flex flex-wrap gap-1.5">
                    {selectedProduct.sizes?.map(s => {
                      const stockColor = s.stock > 10 ? 'text-green-400' : s.stock >= 3 ? 'text-amber-400' : 'text-red-400'
                      return (
                      <button key={s.size} onClick={() => setSelectedSize(s.size)}
                        disabled={s.stock === 0}
                        className={cn(
                          'px-3.5 py-2 rounded-lg text-sm font-mono border transition-all flex items-center gap-1.5',
                          s.stock === 0 ? 'border-[#252525] text-zinc-700 cursor-not-allowed opacity-50' :
                          selectedSize === s.size ? 'border-accent bg-accent text-white shadow-md shadow-accent/20' :
                          'border-[#252525] text-zinc-200 hover:border-accent/50 hover:bg-white/5'
                        )}>
                        {s.size}
                        <span className={cn('text-[10px] px-1.5 py-0.5 rounded-full bg-black/30', selectedSize === s.size ? 'text-white/90' : stockColor)}>{s.stock}</span>
                      </button>
                      )
                    })}
                    {/* N/A option for products without a size concept */}
                    <button onClick={() => setSelectedSize('N/A')}
                      className={cn(
                        'px-2.5 py-1 rounded-lg text-xs border transition-colors',
                        selectedSize === 'N/A' ? 'border-zinc-400 bg-zinc-700/40 text-zinc-200' :
                        'border-zinc-700 text-zinc-500 hover:border-zinc-500 hover:text-zinc-400'
                      )}>
                      N/A
                    </button>
                  </div>
                  )}
                  <div className="flex items-center gap-2">
                    <div className="flex items-center gap-1 border border-border rounded-lg">
                      <button onClick={() => setQty(q => Math.max(1, q - 1))}
                        className="w-8 h-8 flex items-center justify-center text-zinc-500 hover:text-white"><Minus size={13} /></button>
                      <span className="w-8 text-center text-sm text-white">{qty}</span>
                      <button onClick={() => {
                        const max = selectedProduct.sizes?.find(s => s.size === selectedSize)?.stock || 99
                        setQty(q => Math.min(max, q + 1))
                      }} className="w-8 h-8 flex items-center justify-center text-zinc-500 hover:text-white">
                        <Plus size={13} />
                      </button>
                    </div>
                    <button onClick={addToCart}
                      className="btn-primary no-drag flex-1 text-sm py-1.5 rounded-lg flex items-center justify-center gap-1.5">
                      <Plus size={14} /> Agregar al carrito
                    </button>
                  </div>
                </motion.div>
              )}
            </div>

            {/* Cart items */}
            <div className="flex-1 overflow-y-auto divide-y divide-border">
              {cart.length === 0 ? (
                <div className="flex flex-col items-center justify-center h-full text-zinc-700">
                  <ShoppingCart size={36} className="mb-3 opacity-40" />
                  <p className="text-sm">Carrito vacío</p>
                </div>
              ) : (
                cart.map(it => (
                  <motion.div key={it.key}
                    initial={{ opacity: 0, y: -6 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.2 }}
                    className={cn('px-4 py-3 space-y-2 transition-colors duration-300',
                      flashKey === it.key ? 'bg-accent/10 ring-1 ring-accent/30 rounded-lg' : 'hover:bg-white/[0.02]'
                    )}>
                    <div className="flex items-center gap-2">
                      {/* Editable product name */}
                      <input
                        value={it.editedName}
                        onChange={e => updateCartField(it.key, 'editedName', e.target.value)}
                        className="flex-1 min-w-0 bg-transparent text-sm text-white font-medium border-0 border-b border-transparent focus:border-zinc-600 outline-none px-0 py-0.5 no-drag"
                        title="Editar nombre para esta venta"
                      />
                      <span className="text-xs text-zinc-500 shrink-0">
                        {hasRealSize(it.size) ? `T.${it.size}` : ''}{it.color ? `${hasRealSize(it.size) ? ' · ' : ''}${it.color}` : ''}
                      </span>
                      {Number(it.priceTarjeta) > 0 && (
                        <button
                          onClick={() => switchPriceMode(it.key, it.priceMode === 'tarjeta' ? 'normal' : 'tarjeta')}
                          title="Cambiar entre precio normal y precio de lista"
                          className={cn('shrink-0 text-[9px] font-semibold px-1.5 py-0.5 rounded border no-drag transition-colors',
                            it.priceMode === 'tarjeta'
                              ? 'text-accent bg-accent/10 border-accent/30'
                              : 'text-zinc-500 bg-white/5 border-border hover:text-zinc-300')}>
                          {it.priceMode === 'tarjeta' ? 'LISTA' : 'NORMAL'}
                        </button>
                      )}
                      <button onClick={() => removeItem(it.key)}
                        className="text-zinc-600 hover:text-red-400 transition-colors p-1 shrink-0">
                        <Trash2 size={12} />
                      </button>
                    </div>
                    <div className="flex items-center gap-2">
                      {/* Editable price */}
                      <div className="flex items-center gap-1">
                        <span className="text-zinc-600 text-xs">$</span>
                        <input
                          type="number" min="0" step="0.01"
                          value={it.editedPrice}
                          onChange={e => updateCartField(it.key, 'editedPrice', e.target.value)}
                          className="w-24 bg-[#111] border border-border rounded px-2 py-0.5 text-xs text-white no-drag focus:border-accent outline-none"
                          title="Editar precio para esta venta"
                        />
                      </div>
                      {/* Qty controls */}
                      <div className="flex items-center gap-1 border border-[#252525] rounded-lg ml-auto">
                        <button onClick={() => updateQty(it.key, -1)}
                          className="w-8 h-8 flex items-center justify-center text-zinc-400 hover:text-accent transition-colors"><Minus size={14} /></button>
                        <span className="w-8 text-center text-sm font-semibold text-white">{it.qty}</span>
                        <button onClick={() => updateQty(it.key, 1)}
                          className="w-8 h-8 flex items-center justify-center text-zinc-400 hover:text-accent transition-colors"><Plus size={14} /></button>
                      </div>
                      <span className="w-20 text-right text-sm font-medium text-white tabular-nums shrink-0">
                        {formatCurrency((Number(it.editedPrice) || 0) * it.qty)}
                      </span>
                    </div>
                  </motion.div>
                ))
              )}
            </div>
          </div>

          {/* RIGHT: Checkout */}
          <div className="flex flex-col w-[45%] overflow-y-auto p-4 space-y-4">
            {/* Client */}
            <div className="relative">
              <label className={labelCls}>Cliente (opcional)</label>
              {selectedClient ? (
                <div>
                  <div className="flex items-center justify-between bg-[#0a0a0a] border border-border rounded-lg px-3 py-2">
                    <div className="flex items-center gap-2">
                      <User size={14} className="text-zinc-500" />
                      <span className="text-sm text-white">{selectedClient.name}</span>
                      {activeList !== 'publico' && (
                        <span className={`text-[10px] font-bold uppercase tracking-wide px-1.5 py-0.5 rounded border ${activeList === 'mayorista' ? 'text-sky-300 bg-sky-500/10 border-sky-500/30' : 'text-purple-300 bg-purple-500/10 border-purple-500/30'}`}>
                          Lista {PRICE_LIST_LABEL[activeList]}
                        </span>
                      )}
                      {selectedClient.balance > 0 && (
                        <span className="text-xs text-amber-400">Debe {formatCurrency(selectedClient.balance)}</span>
                      )}
                    </div>
                    <button onClick={() => { setSelectedClient(null); setClientSearch(''); setRedeemPoints(false) }}>
                      <X size={14} className="text-zinc-600 hover:text-white" />
                    </button>
                  </div>
                  {canRedeem && (
                    <button
                      onClick={() => setRedeemPoints(v => !v)}
                      className={cn(
                        'no-drag mt-1.5 w-full flex items-center justify-between px-3 py-1.5 rounded-lg border text-xs transition-colors',
                        redeemPoints
                          ? 'border-accent/40 bg-accent/10 text-accent'
                          : 'border-border text-zinc-500 hover:text-zinc-300 hover:border-zinc-600'
                      )}
                    >
                      <span className="flex items-center gap-1.5">
                        <Gift size={12} />
                        Canjear {clientPoints} puntos = {formatCurrency(clientPoints * pointsCfg.value)} descuento
                      </span>
                      <span className={cn('w-4 h-4 rounded-full border flex items-center justify-center shrink-0', redeemPoints ? 'border-accent bg-accent' : 'border-zinc-600')}>
                        {redeemPoints && <span className="w-2 h-2 rounded-full bg-black" />}
                      </span>
                    </button>
                  )}
                </div>
              ) : (
                <>
                  <input value={clientSearch} onChange={e => setClientSearch(e.target.value)}
                    placeholder="Buscar cliente..." className={inputCls}
                    onBlur={() => setTimeout(() => setClientResults([]), 150)} />
                  <AnimatePresence>
                    {clientResults.length > 0 && (
                      <motion.div initial={{ opacity: 0, y: -4 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }}
                        className="absolute top-full left-0 right-0 mt-1 bg-card border border-border rounded-xl overflow-hidden z-20 shadow-xl">
                        {clientResults.map(c => (
                          <button key={c.id} onMouseDown={() => { setSelectedClient(c); setClientSearch(''); setClientResults([]) }}
                            className="w-full flex items-center justify-between px-4 py-2.5 hover:bg-white/5 text-left">
                            <span className="text-sm text-white">{c.name}</span>
                            <span className="text-xs text-zinc-500">{c.phone}</span>
                          </button>
                        ))}
                      </motion.div>
                    )}
                  </AnimatePresence>
                </>
              )}
            </div>

            {/* Payment method */}
            {!splitPayment ? (
              <>
                <div data-tour="ventas-pagos">
                  <div className="flex items-center justify-between mb-1.5">
                    <label className={labelCls}>Medio de pago</label>
                    <button onClick={enableSplitPayment}
                      className="text-xs text-zinc-500 hover:text-accent transition-colors no-drag">
                      Dividir →
                    </button>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    {paymentMethods.map(({ id, icon: Icon, color }) => (
                      <button key={id} onClick={() => { setPay(id); setInstallments(1) }}
                        className={cn(
                          'flex items-center gap-2 px-3 py-2.5 rounded-lg text-sm border transition-all',
                          paymentMethod === id
                            ? 'border-accent bg-accent text-white shadow-md shadow-accent/20'
                            : 'border-[#252525] text-zinc-400 hover:text-zinc-200 hover:border-accent/40'
                        )}>
                        <Icon size={15} className={paymentMethod === id ? 'text-white' : color} />
                        {id}
                      </button>
                    ))}
                  </div>
                </div>
                {paymentMethod === 'Tarjeta Crédito' && (
                  <div>
                    <label className={labelCls}>Cuotas</label>
                    <div className="flex gap-1.5 flex-wrap">
                      {INSTALLMENT_OPTIONS.map(n => (
                        <button key={n} onClick={() => setInstallments(n)}
                          className={cn(
                            'px-3 py-1.5 rounded-lg text-xs border transition-colors',
                            installments === n ? 'border-accent bg-accent/10 text-white' : 'border-border text-zinc-500 hover:text-zinc-200'
                          )}>
                          {n === 1 ? '1 cuota' : `${n} cuotas`}
                          {surcharges[getSurchargeKey('Tarjeta Crédito', n)] > 0 &&
                            <span className="ml-1 text-zinc-500">+{surcharges[getSurchargeKey('Tarjeta Crédito', n)]}%</span>}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
                {paymentMethod === 'Efectivo' && (
                  <div>
                    <label className={labelCls}>Monto recibido $</label>
                    <input ref={receivedRef} type="number" min="0" step="0.01"
                      value={amountReceived}
                      onChange={e => setAmountReceived(e.target.value)}
                      placeholder="0,00"
                      className={cn(inputCls, cashInsufficient ? 'border-red-500/60' : '')} />
                    {amountReceived !== '' && (
                      cashInsufficient
                        ? <p className="text-sm text-red-400 mt-1.5 font-semibold">Monto insuficiente</p>
                        : (
                          <div className="mt-2 bg-green-500/10 border border-green-500/30 rounded-xl px-4 py-2.5 flex items-center justify-between">
                            <span className="text-xs text-green-400 uppercase tracking-wider font-semibold">Vuelto</span>
                            <span className="text-3xl font-extrabold text-green-400 tabular-nums">{formatCurrency(changeAmt)}</span>
                          </div>
                        )
                    )}
                  </div>
                )}
                {paymentMethod === 'Transferencia' && (
                  <div>
                    <label className={labelCls}>Monto recibido $</label>
                    <input type="number" min="0" step="0.01"
                      value={transferReceived}
                      onChange={e => setTransferReceived(e.target.value)}
                      placeholder="0,00"
                      className={cn(inputCls, transferInsufficient ? 'border-red-500/60' : '')} />
                    {transferReceived !== '' && (
                      transferInsufficient
                        ? <p className="text-sm text-red-400 mt-1.5 font-semibold">Falta {formatCurrency(total - transferReceivedAmt)}</p>
                        : transferDiff > 0
                          ? (
                            <div className="mt-2 bg-amber-500/10 border border-amber-500/30 rounded-xl px-4 py-2.5 flex items-center justify-between">
                              <span className="text-xs text-amber-400 uppercase tracking-wider font-semibold">Diferencia a favor</span>
                              <span className="text-3xl font-extrabold text-amber-400 tabular-nums">{formatCurrency(transferDiff)}</span>
                            </div>
                          )
                          : <p className="text-sm text-green-400 mt-1.5 font-semibold">✓ Coincide con el total</p>
                    )}
                  </div>
                )}
              </>
            ) : (
              /* Split payment mode */
              <div>
                <div className="flex items-center justify-between mb-2">
                  <label className={labelCls}>Medios de pago</label>
                  <button onClick={() => setSplitPayment(false)}
                    className="text-xs text-zinc-500 hover:text-white transition-colors no-drag">
                    ← Un solo medio
                  </button>
                </div>
                <div className="space-y-1.5">
                  {paymentRows.map((row, i) => {
                    const rowRate = surcharges[getSurchargeKey(row.method, row.installments)] ?? 0
                    const rowBase = Number(row.baseAmount) || 0
                    const rowFinal = rowBase * (1 + rowRate / 100)
                    return (
                      <div key={i} className="flex items-center gap-1">
                        <select value={row.method}
                          onChange={e => updatePaymentRow(i, 'method', e.target.value)}
                          className="flex-1 bg-[#0a0a0a] border border-border rounded-lg px-2 py-1.5 text-xs text-white no-drag">
                          {paymentMethods.map(m => <option key={m.id} value={m.id}>{m.id}</option>)}
                        </select>
                        <input type="number" min="0" step="0.01"
                          value={row.baseAmount}
                          onChange={e => updatePaymentRow(i, 'baseAmount', e.target.value)}
                          placeholder="0"
                          className="w-20 bg-[#0a0a0a] border border-border rounded-lg px-2 py-1.5 text-xs text-white no-drag text-right"
                        />
                        {row.method === 'Tarjeta Crédito' && (
                          <select value={row.installments}
                            onChange={e => updatePaymentRow(i, 'installments', Number(e.target.value))}
                            className="w-12 bg-[#0a0a0a] border border-border rounded-lg px-1 py-1.5 text-xs text-white no-drag">
                            {INSTALLMENT_OPTIONS.map(n => <option key={n} value={n}>{n}c</option>)}
                          </select>
                        )}
                        {rowRate > 0 && rowBase > 0 && (
                          <span className="text-xs text-amber-400 shrink-0 w-14 text-right tabular-nums">{formatCurrency(rowFinal)}</span>
                        )}
                        {paymentRows.length > 1 && (
                          <button onClick={() => removePaymentRow(i)}
                            className="text-zinc-600 hover:text-red-400 p-0.5 shrink-0 no-drag">
                            <X size={12} />
                          </button>
                        )}
                      </div>
                    )
                  })}
                </div>
                <button onClick={addPaymentRow}
                  className="no-drag w-full text-xs text-zinc-600 hover:text-zinc-400 border border-dashed border-border/60 rounded-lg py-1.5 mt-1.5 transition-colors">
                  + Agregar método
                </button>
                {net > 0 && Math.abs(splitRemaining) > 0.01 && (
                  <p className={cn('text-xs text-right mt-1', splitRemaining > 0 ? 'text-amber-400' : 'text-red-400')}>
                    {splitRemaining > 0 ? `Falta: ${formatCurrency(splitRemaining)}` : `Excede: ${formatCurrency(-splitRemaining)}`}
                  </p>
                )}
              </div>
            )}

            {/* Voucher + Seller */}
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className={labelCls}>Comprobante</label>
                <select value={voucherType} onChange={e => setVoucherType(e.target.value)}
                  className="input-field w-full bg-[#0a0a0a] border border-border rounded-lg px-3 py-2 text-sm text-white no-drag">
                  {(condFiscal === 'MONO' ? VOUCHER_TYPES_MONO : VOUCHER_TYPES_RI).map(v => (
                    <option key={v.id} value={v.id}>{v.label}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className={labelCls}>Vendedora</label>
                {sellers.length > 0 ? (
                  <select value={seller} onChange={e => setSeller(e.target.value)}
                    className="input-field w-full bg-[#0a0a0a] border border-border rounded-lg px-3 py-2 text-sm text-white no-drag">
                    <option value="">Sin asignar</option>
                    {sellers.map(s => (
                      <option key={s.id} value={s.name}>{s.name}</option>
                    ))}
                  </select>
                ) : (
                  <input
                    value={seller}
                    onChange={e => setSeller(e.target.value)}
                    placeholder="Nombre de vendedora"
                    className={inputCls}
                  />
                )}
              </div>
            </div>

            {/* Discount */}
            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label className="text-xs text-zinc-500 uppercase tracking-wider inline-flex items-center gap-1">Descuento <HelpTip text={TOOLTIPS.descuentoPct}><span className="cursor-help text-zinc-600 normal-case">ⓘ</span></HelpTip></label>
                <div className="flex gap-1 no-drag">
                  <button onClick={() => setDiscountType('amount')}
                    className={cn('px-2.5 py-1 rounded-md text-xs border transition-colors',
                      discountType === 'amount' ? 'border-accent bg-accent/10 text-white' : 'border-border text-zinc-500 hover:text-zinc-200')}>
                    $ Monto
                  </button>
                  <button onClick={() => setDiscountType('percent')}
                    className={cn('px-2.5 py-1 rounded-md text-xs border transition-colors',
                      discountType === 'percent' ? 'border-accent bg-accent/10 text-white' : 'border-border text-zinc-500 hover:text-zinc-200')}>
                    % Porcentaje
                  </button>
                </div>
              </div>
              <input type="number" min="0" step={discountType === 'percent' ? '1' : '0.01'}
                max={discountType === 'percent' ? 100 : undefined}
                value={discount}
                onChange={e => {
                  let v = Math.max(0, Number(e.target.value))
                  if (discountType === 'percent') v = Math.min(v, 100)
                  setDiscount(v)
                }}
                placeholder={discountType === 'percent' ? '0 a 100' : '0,00'} className={inputCls} />
              <div className="flex gap-1.5 mt-2 no-drag">
                {[5, 10, 15, 20, 30].map(p => (
                  <button key={p} onClick={() => { setDiscountType('percent'); setDiscount(p) }}
                    className={cn('flex-1 py-1.5 rounded-lg text-xs border transition-colors',
                      discountType === 'percent' && Number(discount) === p
                        ? 'border-accent bg-accent text-white'
                        : 'border-[#252525] text-zinc-400 hover:text-white hover:border-accent/40')}>
                    {p}%
                  </button>
                ))}
              </div>
              {discountAmt > 0 && (
                <p className="text-xs text-red-400 mt-1">
                  Descuento: -{formatCurrency(discountAmt)}{discountType === 'percent' ? ` (${discountPct}%)` : ''}
                </p>
              )}
            </div>

            {/* Vale de descuento */}
            <div>
              <label className={labelCls}>Vale de descuento (opcional)</label>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={valeInput}
                  onChange={e => { setValeInput(e.target.value.toUpperCase()); setValeError('') }}
                  placeholder="Ej: VALE-2026-AB12"
                  className={cn(inputCls, valeCode ? 'border-green-500/50' : '')}
                  disabled={!!valeCode}
                />
                {valeCode ? (
                  <button onClick={() => { setValeCode(''); setValeInput(''); setValeDiscount(0); setValeKind(null); setValeInfo(null) }}
                    className="no-drag px-3 py-2 text-xs text-red-400 border border-red-500/30 hover:bg-red-500/10 rounded-lg transition-colors shrink-0">
                    Quitar
                  </button>
                ) : (
                  <button
                    onClick={async () => {
                      if (!valeInput.trim()) return
                      setValeValidating(true); setValeError('')
                      try {
                        const res = await api.vouchers.validate(valeInput.trim())
                        if (!res.valid) { setValeError(res.message); return }
                        const v = res.voucher
                        let disc = 0
                        if (v.type === 'fixed') disc = v.value
                        else if (v.type === 'percent') disc = subtotal * v.value / 100
                        setValeDiscount(disc)
                        setValeKind(v.type)
                        setValeInfo(v)
                        setValeCode(v.code)
                        toast.success(`Vale ${v.code} aplicado — ${v.type === 'fixed' ? formatCurrency(disc) : `${v.value}%`} OFF`)
                      } catch (e) { setValeError(e.message || 'Error al validar') }
                      finally { setValeValidating(false) }
                    }}
                    disabled={valeValidating}
                    className="no-drag px-3 py-2 text-xs border border-border text-zinc-400 hover:text-white hover:border-zinc-500 rounded-lg transition-colors shrink-0">
                    {valeValidating ? '...' : 'Validar'}
                  </button>
                )}
              </div>
              {valeError && <p className="text-xs text-red-400 mt-1">{valeError}</p>}
              {valeCode && (
                <p className="text-xs text-green-400 mt-1 flex items-center gap-1">
                  <CheckCircle size={11} />
                  Vale aplicado — {valeKind === 'fixed' ? formatCurrency(computedValeDiscount) : `${valeInfo?.value}%`} de descuento
                </p>
              )}
            </div>

            {/* Totals */}
            <div className="bg-[#181818] border border-[#252525] rounded-xl p-4 space-y-2">
              <div className="flex justify-between text-sm">
                <span className="text-zinc-500">Subtotal</span>
                <span className="text-white tabular-nums">{formatCurrency(subtotal)}</span>
              </div>
              {discountAmt > 0 && (
                <div className="flex justify-between text-sm">
                  <span className="text-zinc-500">Descuento{discountType === 'percent' ? ` (${discountPct}%)` : ''}</span>
                  <span className="text-red-400 tabular-nums">-{formatCurrency(discountAmt)}</span>
                </div>
              )}
              {pointsDiscount > 0 && (
                <div className="flex justify-between text-sm">
                  <span className="text-accent flex items-center gap-1"><Gift size={11} /> Puntos canjeados</span>
                  <span className="text-accent tabular-nums">-{formatCurrency(pointsDiscount)}</span>
                </div>
              )}
              {computedValeDiscount > 0 && (
                <div className="flex justify-between text-sm">
                  <span className="text-purple-400 flex items-center gap-1"><Tag size={11} /> Vale {valeCode}</span>
                  <span className="text-purple-400 tabular-nums">-{formatCurrency(computedValeDiscount)}</span>
                </div>
              )}
              {promoDiscount > 0 && (
                <div className="flex justify-between text-sm">
                  <span className="text-emerald-400 flex items-center gap-1">🏷️ Promo{promoApplied ? `: ${promoApplied}` : ''}</span>
                  <span className="text-emerald-400 tabular-nums">-{formatCurrency(promoDiscount)}</span>
                </div>
              )}
              {!splitPayment && surchargeRate > 0 && !listaEfectivo && (
                <div className="flex justify-between text-sm">
                  <span className="text-zinc-500">Recargo {surchargeRate}%</span>
                  <span className="text-amber-400 tabular-nums">+{formatCurrency(surchargeAmt)}</span>
                </div>
              )}
              {splitPayment && splitRows.length > 0 && (
                <div className="border-t border-border/50 pt-2 space-y-1">
                  {splitRows.map((r, i) => (
                    <div key={i} className="flex justify-between text-xs">
                      <span className="text-zinc-400">{r.method}{r.installments > 1 ? ` ${r.installments}c` : ''}</span>
                      <div className="flex items-center gap-2">
                        {r.rate > 0 && r.base > 0 && !listaEfectivo && <span className="text-amber-400">+{r.rate}%</span>}
                        <span className="text-white tabular-nums">{formatCurrency(r.final)}</span>
                      </div>
                    </div>
                  ))}
                </div>
              )}
              <div className="border-t border-[#252525] pt-3 flex justify-between items-center font-bold">
                <span className="text-white text-lg">TOTAL</span>
                <span className={cn('text-3xl font-extrabold tabular-nums', splitPayment && Math.abs(splitRemaining) > 0.01 ? 'text-red-400' : 'text-accent')}>
                  {formatCurrency(total)}
                </span>
              </div>
              {listaEfectivo && !splitPayment && net > 0 && (
                <div className="text-xs text-right -mt-1">
                  <span className={paymentMethod === 'Efectivo' ? 'text-green-400' : 'text-zinc-400'}>
                    {paymentMethod === 'Efectivo' ? 'Precio efectivo' : 'Precio de lista'}
                  </span>
                </div>
              )}
              {!splitPayment && installments > 1 && singleTotal > 0 && (
                <div className="text-xs text-amber-400 text-right">
                  {installments} cuotas de {formatCurrency(perInstallment)} c/u
                </div>
              )}
            </div>

            <div className="space-y-2" data-tour="ventas-ingresar">
              {cart.length > 0 && !payReady && (
                <p className="text-xs text-amber-400 text-center">
                  {splitPayment
                    ? `Falta asignar ${formatCurrency(Math.max(0, splitRemaining))} en los medios de pago`
                    : 'Elegí un medio de pago para continuar'}
                </p>
              )}
              <HelpTip text={TOOLTIPS.ingresar} side="top">
              <button
                onClick={handleIngresar}
                disabled={cart.length === 0 || completing || facturando || !payReady}
                className="no-drag w-full disabled:opacity-40 disabled:cursor-not-allowed font-bold py-3.5 rounded-xl flex items-center justify-center gap-2 text-base bg-green-600 hover:bg-green-500 text-white shadow-lg shadow-green-900/30 transition-all"
              >
                <CheckCircle size={18} />
                {completing ? 'Procesando...' : (trainingMode ? 'INGRESAR (PRÁCTICA)' : 'INGRESAR')}
              </button>
              </HelpTip>
              <div className="flex gap-2">
                <HelpTip text={trainingMode ? 'Deshabilitado en modo entrenamiento' : TOOLTIPS.facturar} side="top">
                <button
                  onClick={handleFacturar}
                  disabled={cart.length === 0 || completing || facturando || trainingMode || !payReady}
                  className="no-drag flex-1 disabled:opacity-40 disabled:cursor-not-allowed font-bold py-3 rounded-xl flex items-center justify-center gap-2 text-base bg-accent hover:bg-accent-hover text-white shadow-lg shadow-accent/20 transition-all"
                >
                  <ShieldCheck size={18} />
                  FACTURAR
                </button>
                </HelpTip>
                <button onClick={clearCart} title="F10 — Limpiar"
                  className="no-drag px-4 py-3 border border-[#252525] rounded-xl text-zinc-500 hover:text-white hover:border-zinc-500 transition-colors text-sm">
                  F10
                </button>
              </div>
              <p className="text-center text-xs text-zinc-600">
                <span className="text-accent font-medium">FACTURAR</span> = CAE AFIP · <span className="text-green-400 font-medium">INGRESAR</span> = ticket sin CAE · Total: <span className="text-white font-bold tabular-nums">{formatCurrency(total)}</span>
              </p>
            </div>

            {lastSale && (
              <div className="flex gap-2">
                <button onClick={() => printTicket(lastSale, biz, lastSalePoints)}
                  className="flex-1 border border-border hover:border-zinc-600 text-zinc-400 hover:text-white py-2 rounded-xl transition-colors flex items-center justify-center gap-2 text-sm">
                  <Printer size={14} /> Ticket
                </button>
                <button onClick={() => { setChangeTicketModal(lastSale); setGiftSel({}) }}
                  className="flex-1 border border-border hover:border-zinc-600 text-zinc-400 hover:text-white py-2 rounded-xl transition-colors flex items-center justify-center gap-2 text-sm">
                  <Gift size={14} /> Ticket cambio
                </button>
              </div>
            )}
            <div className="flex gap-2">
              <button onClick={openExchangeModal}
                className="flex-1 border border-dashed border-border hover:border-zinc-600 text-zinc-500 hover:text-zinc-300 py-2 rounded-xl transition-colors flex items-center justify-center gap-1.5 text-xs">
                <ArrowLeftRight size={12} /> Cambio
              </button>
              <button onClick={openReturnModal}
                className="flex-1 border border-dashed border-border hover:border-zinc-600 text-zinc-500 hover:text-zinc-300 py-2 rounded-xl transition-colors flex items-center justify-center gap-1.5 text-xs">
                <RotateCcw size={12} /> Devolución
              </button>
            </div>
          </div>
          </div>
        </div>
      ) : (
        /* HISTORIAL */
        <div className="flex-1 overflow-hidden flex flex-col p-6">
          <div className="flex gap-3 mb-4 shrink-0">
            <input type="date" value={hFrom} onChange={e => { setHFrom(e.target.value); setHPage(1) }}
              className="input-field bg-card border border-border rounded-lg px-3 py-2 text-sm text-white no-drag" />
            <input type="date" value={hTo} onChange={e => { setHTo(e.target.value); setHPage(1) }}
              className="input-field bg-card border border-border rounded-lg px-3 py-2 text-sm text-white no-drag" />
            {(hFrom || hTo) && (
              <button onClick={() => { setHFrom(''); setHTo(''); setHPage(1) }}
                className="text-xs text-zinc-500 hover:text-white px-2">
                <X size={14} />
              </button>
            )}
          </div>

          <div className="bg-card border border-border rounded-xl overflow-hidden flex-1 flex flex-col">
            {(() => {
              const hasSellers = sellers.length > 0
              const cols = hasSellers ? '90px 1fr 1fr 0.9fr 0.75fr 50px 0.9fr auto' : '90px 1fr 1fr 1fr 50px 1fr auto'
              const skeletonCols = hasSellers ? 8 : 7
              return (
                <>
                  <div className="grid text-[11px] text-zinc-500 uppercase tracking-wider px-4 py-2.5 border-b border-border bg-surface shrink-0"
                    style={{ gridTemplateColumns: cols }}>
                    <span>N° Venta</span><span>Fecha</span><span>Cliente</span>
                    <span>Método</span>
                    {hasSellers && <span>Vendedora</span>}
                    <span>Tipo</span><span className="text-right">Total</span><span />
                  </div>
                  <div className="flex-1 overflow-y-auto divide-y divide-border">
                    {hLoading ? (
                      <SkeletonTable rows={6} cols={skeletonCols} />
                    ) : history.sales.length === 0 ? (
                      <EmptyState icon={ShoppingCart} title="Sin ventas en el período" />
                    ) : (
                      history.sales.map(s => (
                        <div key={s.id}
                          className={cn('row-alt grid items-center px-4 py-3 text-sm cursor-pointer', s.voided && 'opacity-40')}
                          style={{ gridTemplateColumns: cols }}
                          onClick={() => api.sales.get(s.id).then(setDetailModal)}>
                          <span className="text-zinc-400 font-mono text-xs">{s.sale_number || `#${s.id}`}</span>
                          <span className="text-zinc-400 text-xs">{formatDateTime(s.created_at)}</span>
                          <span className="text-zinc-300 truncate">{s.client_name || '—'}</span>
                          <span className="text-xs text-zinc-400 truncate">
                            {s.payment_method}{s.installments > 1 ? ` ${s.installments}c` : ''}
                          </span>
                          {hasSellers && (
                            <span className="text-xs text-zinc-400 truncate">{s.seller_name || '—'}</span>
                          )}
                          <span className="flex items-center gap-1">
                            {s.cae
                              ? <span className="text-[10px] px-1.5 py-0.5 bg-violet-500/15 border border-violet-500/30 text-violet-400 rounded font-mono">FAC</span>
                              : <span className="text-[10px] px-1.5 py-0.5 bg-zinc-700/40 border border-zinc-600/30 text-zinc-500 rounded font-mono">TKT</span>
                            }
                            {s.mp_payment_id && (
                              <span className="text-[10px] px-1.5 py-0.5 bg-blue-500/15 border border-blue-500/30 text-blue-400 rounded font-mono" title={`MP ID: ${s.mp_payment_id}`}>MP</span>
                            )}
                          </span>
                          <span className={cn('text-right font-medium tabular-nums', s.voided ? 'line-through text-zinc-600' : 'text-white')}>
                            {formatCurrency(s.total)}
                          </span>
                          <div className="flex gap-1" onClick={e => e.stopPropagation()}>
                            <button onClick={() => api.sales.get(s.id).then(data => data && printTicketFetched(data, biz))}
                              className="p-1.5 text-zinc-600 hover:text-zinc-300 rounded">
                              <Printer size={13} />
                            </button>
                            {!s.voided && (
                              <button onClick={() => openVoidModal(s)}
                                className="p-1.5 text-zinc-600 hover:text-red-400 rounded" title="Anular">
                                <X size={13} />
                              </button>
                            )}
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                </>
              )
            })()}
            <Pagination page={hPage} pages={history.pages} total={history.total} limit={25} onChange={setHPage} />
          </div>
        </div>
      )}

      {/* Pedidos web (Tienda Nube) */}
      {tab === 'pedidos-web' && (() => {
        const pendingCount  = tnOrders.filter(o => !o.imported).length
        const importedCount = tnOrders.length - pendingCount
        const filteredOrders = tnFilter === 'pending'  ? tnOrders.filter(o => !o.imported)
                             : tnFilter === 'imported' ? tnOrders.filter(o => o.imported)
                             : tnOrders
        const chips = [
          { id: 'all',      label: 'Todas',                   count: tnOrders.length },
          { id: 'pending',  label: '⏳ Pendientes de importar', count: pendingCount },
          { id: 'imported', label: '✅ Ya importadas',          count: importedCount },
        ]
        return (
        <div className="flex-1 overflow-hidden flex flex-col p-6">
          <div className="flex items-center justify-between mb-3 shrink-0">
            <div className="flex items-center gap-3">
              <p className="text-sm text-zinc-400">Pedidos abiertos en Tienda Nube — importalos como pedidos locales</p>
              {pendingCount > 0 && (
                <span className="text-xs font-semibold text-amber-400 bg-amber-400/10 border border-amber-400/30 rounded-full px-2.5 py-0.5">
                  {pendingCount} {pendingCount === 1 ? 'orden pendiente' : 'órdenes pendientes'} de importar
                </span>
              )}
            </div>
            <button onClick={loadTnOrders} disabled={tnLoading}
              className="flex items-center gap-2 px-3 py-1.5 text-sm border border-border rounded-lg text-zinc-400 hover:text-white transition-colors">
              <RefreshCw size={13} className={tnLoading ? 'animate-spin' : ''} /> Actualizar
            </button>
          </div>

          {/* Chips de filtro rápido */}
          <div className="flex items-center gap-1.5 mb-3 shrink-0">
            {chips.map(c => (
              <button key={c.id} onClick={() => setTnFilter(c.id)}
                className={cn('px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors',
                  tnFilter === c.id
                    ? 'border-accent bg-accent/10 text-accent'
                    : 'border-border text-zinc-400 hover:text-white hover:border-zinc-500')}>
                {c.label} <span className="opacity-60">({c.count})</span>
              </button>
            ))}
          </div>

          <div className="flex-1 overflow-y-auto bg-card border border-border rounded-xl divide-y divide-border">
            {tnLoading ? (
              <div className="flex items-center justify-center py-16 text-zinc-600 text-sm">Cargando pedidos...</div>
            ) : filteredOrders.length === 0 ? (
              <div className="flex flex-col items-center justify-center py-16 text-zinc-600">
                <Store size={32} className="mb-3 opacity-40" />
                <p className="text-sm">
                  {tnFilter === 'pending'  ? 'No hay órdenes pendientes de importar'
                 : tnFilter === 'imported' ? 'Todavía no importaste ninguna orden'
                 : 'Sin pedidos abiertos en Tienda Nube'}
                </p>
              </div>
            ) : filteredOrders.map(order => (
              <div key={order.id} className="row-alt flex items-center px-4 py-3 gap-4">
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-sm text-white font-medium">Pedido #{order.number}</span>
                    <span className="text-xs text-zinc-500">{order.customer?.name} {order.customer?.surname}</span>
                    {/* Badge estado en DELPA */}
                    {!order.imported ? (
                      <span title="Esta orden todavía no fue procesada en DELPA. Hacé click en Importar."
                        className="inline-flex items-center gap-1 text-[11px] font-semibold text-amber-400 bg-amber-400/10 border border-amber-400/30 rounded-full px-2 py-0.5">
                        <Clock size={11} /> Sin importar
                      </span>
                    ) : order.migration ? (
                      <span title="Esta orden fue importada antes de la actualización. El stock ya fue procesado."
                        className="inline-flex items-center gap-1 text-[11px] font-semibold text-green-400 bg-green-400/10 border border-green-400/30 rounded-full px-2 py-0.5">
                        <CheckCircle size={11} /> Importada (historial)
                      </span>
                    ) : order.importStatus === 'warning' ? (
                      <span title="Algunos productos no tenían stock suficiente al importar"
                        className="inline-flex items-center gap-1 text-[11px] font-semibold text-orange-400 bg-orange-400/10 border border-orange-400/30 rounded-full px-2 py-0.5">
                        <AlertTriangle size={11} /> Importada con advertencias
                      </span>
                    ) : (
                      <span title={`Stock descontado automáticamente el ${formatDateTime(order.importedAt)}`}
                        className="inline-flex items-center gap-1 text-[11px] font-semibold text-green-400 bg-green-400/10 border border-green-400/30 rounded-full px-2 py-0.5">
                        <CheckCircle size={11} /> Importada el {formatDateTime(order.importedAt)}
                      </span>
                    )}
                  </div>
                  <div className="text-xs text-zinc-500 mt-0.5">
                    {(order.products || []).map(p => `${p.name} ×${p.quantity}`).join(', ').substring(0, 80)}
                  </div>
                </div>
                <span className="text-sm font-bold text-white tabular-nums shrink-0">
                  ${Number(order.total || 0).toLocaleString('es-AR')}
                </span>
                {/* Botón según estado: nunca mostrar Importar en órdenes ya procesadas */}
                {order.imported ? (
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      onClick={() => viewInDelpa(order.localOrderId)}
                      className="flex items-center gap-1.5 px-3 py-1.5 text-xs bg-green-500/10 border border-green-500/30 rounded-lg text-green-400 hover:bg-green-500/20 transition-colors">
                      <Eye size={12} /> Ver en DELPA
                    </button>
                    {order.migration && (
                      <button
                        onClick={() => unmarkTnOrder(order)}
                        disabled={tnUnmarking === order.id}
                        title="Marcar como NO importada — solo si sabés que esta orden en realidad no fue procesada"
                        className="flex items-center gap-1.5 px-2.5 py-1.5 text-xs border border-amber-500/30 rounded-lg text-amber-400 hover:bg-amber-500/10 transition-colors disabled:opacity-50">
                        <AlertTriangle size={12} /> {tnUnmarking === order.id ? '...' : 'Marcar como NO importada'}
                      </button>
                    )}
                  </div>
                ) : (
                  <button
                    onClick={() => importTnOrder(order.id)}
                    disabled={tnImporting === order.id}
                    className="flex items-center gap-1.5 px-3 py-1.5 text-xs bg-accent/10 border border-accent/30 rounded-lg text-accent hover:bg-accent/20 transition-colors disabled:opacity-50 shrink-0">
                    <Download size={12} />
                    {tnImporting === order.id ? 'Importando...' : 'Importar a DELPA'}
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>
        )
      })()}

      {/* Modal: Ventas pausadas */}
      <Modal open={pauseModal} onClose={() => setPauseModal(false)} title="Ventas pausadas" width="max-w-lg">
        <div className="space-y-3">
          <div className="flex gap-2">
            <button
              onClick={pauseCurrentSale}
              disabled={cart.length === 0 || pausedSales.length >= 3}
              className="no-drag flex-1 flex items-center justify-center gap-2 py-2.5 rounded-xl text-sm font-semibold bg-accent hover:bg-accent-hover text-white disabled:opacity-40 disabled:cursor-not-allowed transition-colors">
              <Pause size={15} /> Pausar venta actual
            </button>
            <button
              onClick={newCleanSale}
              className="no-drag flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl text-sm border border-[#252525] text-zinc-300 hover:text-white hover:border-zinc-500 transition-colors">
              <Plus size={15} /> Nueva venta limpia
            </button>
          </div>
          {pausedSales.length >= 3 && (
            <p className="text-xs text-amber-400">Llegaste al máximo de 3 ventas pausadas. Retomá o descartá alguna para pausar otra.</p>
          )}

          {pausedSales.length === 0 ? (
            <p className="text-sm text-zinc-500 text-center py-8">No hay ventas pausadas.</p>
          ) : (
            <div className="space-y-2">
              {pausedSales.map(p => {
                let ago = ''
                try {
                  const diff = Math.max(0, Date.now() - new Date(String(p.created_at).replace(' ', 'T')).getTime())
                  const min = Math.round(diff / 60000)
                  ago = min < 1 ? 'recién' : min < 60 ? `hace ${min} min` : `hace ${Math.round(min / 60)} h`
                } catch {}
                return (
                  <div key={p.id} className="flex items-center gap-3 bg-[#181818] border border-[#252525] rounded-xl px-3 py-2.5">
                    <div className="w-9 h-9 rounded-lg bg-accent/15 text-accent flex items-center justify-center shrink-0">
                      <ShoppingCart size={16} />
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="text-sm text-white">
                        {p.itemCount} {p.itemCount === 1 ? 'artículo' : 'artículos'} · <span className="text-accent font-semibold">{formatCurrency(p.total)}</span>
                      </p>
                      <p className="text-[11px] text-zinc-500 truncate">
                        {p.client_name ? p.client_name : 'Sin cliente'} · {ago}
                      </p>
                    </div>
                    <button onClick={() => resumePausedSale(p)}
                      className="no-drag flex items-center gap-1 text-xs text-green-400 hover:text-green-300 border border-green-500/30 hover:bg-green-500/10 rounded-lg px-2.5 py-1.5 transition-colors shrink-0">
                      <Play size={12} /> Retomar
                    </button>
                    <button onClick={() => discardPausedSale(p.id)}
                      className="no-drag text-zinc-500 hover:text-red-400 p-1 shrink-0" title="Descartar">
                      <Trash2 size={14} />
                    </button>
                  </div>
                )
              })}
            </div>
          )}
        </div>
      </Modal>

      {/* Modal: Detalle de venta */}
      <Modal open={!!detailModal} onClose={() => setDetailModal(null)} title={`Venta ${detailModal?.sale_number || `#${detailModal?.id}`}`} width="max-w-lg">
        {detailModal && (
          <div className="space-y-3 text-sm">
            <div className="grid grid-cols-2 gap-2 text-zinc-400">
              <div className="flex justify-between"><span>Fecha:</span><span className="text-white">{formatDateTime(detailModal.created_at)}</span></div>
              <div className="flex justify-between"><span>Cliente:</span><span className="text-white">{detailModal.client_name || '—'}</span></div>
              <div className="flex justify-between"><span>Pago:</span><span className="text-white">{detailModal.payment_method}{detailModal.installments > 1 ? ` · ${detailModal.installments} cuotas` : ''}</span></div>
              {detailModal.seller_name && <div className="flex justify-between"><span>Vendedora:</span><span className="text-white">{detailModal.seller_name}</span></div>}
              {detailModal.surcharge_rate > 0 && !listaEfectivo && <div className="flex justify-between"><span>Recargo:</span><span className="text-amber-400">{detailModal.surcharge_rate}%</span></div>}
            </div>
            <div className="border-t border-border pt-3 space-y-1">
              <div className="grid text-[11px] text-zinc-500 uppercase pb-1" style={{ gridTemplateColumns: '2fr 1fr 1fr 1fr' }}>
                <span>Producto</span><span className="text-center">Talle</span><span className="text-center">Cant.</span><span className="text-right">Precio</span>
              </div>
              {detailModal.items?.map((it, i) => (
                <div key={i} className="grid text-sm py-1.5 border-t border-border/50" style={{ gridTemplateColumns: '2fr 1fr 1fr 1fr' }}>
                  <span className="text-zinc-200">{it.product_name}</span>
                  <span className="text-center text-zinc-400">{it.size}</span>
                  <span className="text-center text-zinc-400">×{it.quantity}</span>
                  <span className="text-right text-white tabular-nums">{formatCurrency(it.unit_price * it.quantity)}</span>
                </div>
              ))}
            </div>
            {detailModal.discount > 0 && (
              <div className="flex justify-between text-sm border-t border-border pt-2">
                <span className="text-zinc-400">Descuento{detailModal.discount_type === 'percent' && detailModal.discount_value ? ` (${detailModal.discount_value}%)` : ''}</span>
                <span className="text-red-400 tabular-nums">-{formatCurrency(detailModal.discount)}</span>
              </div>
            )}
            <div className="flex justify-between font-bold text-base border-t border-border pt-2">
              <span className="text-white">TOTAL</span>
              <span className={cn('text-accent tabular-nums', detailModal.voided && 'line-through text-zinc-500')}>{formatCurrency(detailModal.total)}</span>
            </div>
            {detailModal.amount_received > 0 && (
              <div className="flex justify-between text-sm text-zinc-400">
                <span>Recibido / Vuelto</span>
                <span className="text-green-400 tabular-nums">{formatCurrency(detailModal.amount_received)} / {formatCurrency(detailModal.change_given)}</span>
              </div>
            )}
            {detailModal.installments > 1 && (
              <p className="text-xs text-amber-400 text-right">{detailModal.installments} cuotas de {formatCurrency(detailModal.total / detailModal.installments)} c/u</p>
            )}
            {detailModal.cae && (
              <div className="p-3 bg-violet-500/10 border border-violet-500/20 rounded-xl text-xs space-y-1">
                <p className="text-violet-400 font-bold flex items-center gap-1.5"><ShieldCheck size={12} /> Comprobante Electrónico AFIP/ARCA</p>
                <div className="text-zinc-400 space-y-0.5">
                  <div className="flex justify-between"><span>Tipo:</span><span className="text-zinc-200">{detailModal.tipo_cbte === 1 ? 'Factura A' : detailModal.tipo_cbte === 6 ? 'Factura B' : 'Factura C'}</span></div>
                  <div className="flex justify-between"><span>N° Comprobante:</span><span className="text-zinc-200 font-mono">{String(detailModal.pto_venta||0).padStart(4,'0')}-{String(detailModal.cbte_nro||0).padStart(8,'0')}</span></div>
                  <div className="flex justify-between"><span>CAE:</span><span className="text-zinc-200 font-mono">{detailModal.cae}</span></div>
                  {detailModal.cae_fch_vto && <div className="flex justify-between"><span>Vto. CAE:</span><span className="text-zinc-200">{String(detailModal.cae_fch_vto).replace(/(\d{4})(\d{2})(\d{2})/, '$3/$2/$1')}</span></div>}
                </div>
              </div>
            )}
            {detailModal.voided && (
              <div className="p-3 bg-red-500/10 border border-red-500/20 rounded-xl text-xs text-red-400">
                <p className="font-bold">ANULADA</p>
                {detailModal.void_reason && <p className="mt-1">{detailModal.void_reason}</p>}
              </div>
            )}
            <div className="flex gap-2 pt-2 border-t border-border">
              <button onClick={() => { printTicketFetched(detailModal, biz); setDetailModal(null) }}
                className="flex-1 border border-border rounded-lg py-2 text-sm text-zinc-400 hover:text-white flex items-center justify-center gap-2">
                <Printer size={13} /> Ticket
              </button>
              <button onClick={() => { setChangeTicketModal(detailModal); setGiftSel({}); setDetailModal(null) }}
                className="flex-1 border border-border rounded-lg py-2 text-sm text-zinc-400 hover:text-white flex items-center justify-center gap-2">
                <Gift size={13} /> Cambio
              </button>
            </div>
          </div>
        )}
      </Modal>

      {/* Modal: Facturar con AFIP */}
      <Modal open={facturaModal} onClose={closeFacturaModal} title={facturaSuccess ? 'Comprobante generado' : 'Generar comprobante AFIP/ARCA'} width="max-w-sm">
        {facturaSuccess ? (
          /* ── SUCCESS PANEL ── */
          <div className="space-y-4">
            <div className="p-4 bg-green-500/10 border border-green-500/20 rounded-xl text-center">
              <CheckCircle size={32} className="text-green-400 mx-auto mb-2" />
              <p className="text-green-300 font-bold text-sm">¡Comprobante generado exitosamente!</p>
              <p className="text-zinc-400 text-xs mt-1">
                {facturaSuccess.afip.tipoComprobante === 11 ? 'Factura C' : facturaSuccess.afip.tipoComprobante === 6 ? 'Factura B' : 'Factura A'}
                {' '}N° {String(facturaSuccess.afip.ptoVenta).padStart(4,'0')}-{String(facturaSuccess.afip.cbteNro).padStart(8,'0')}
              </p>
              <p className="font-mono text-xs text-zinc-300 mt-1 break-all">CAE: {facturaSuccess.afip.cae}</p>
            </div>

            <button onClick={() => printTicketFetched(facturaSuccess.sale, biz)}
              className="w-full flex items-center justify-center gap-2 border border-border rounded-lg py-2.5 text-sm text-zinc-300 hover:text-white hover:border-zinc-500 transition-colors">
              <Printer size={15} /> Imprimir ticket
            </button>

            <div className="space-y-2">
              <input
                type="email"
                placeholder={facturaSuccess.sale.client_name ? `Email de ${facturaSuccess.sale.client_name}` : 'Email del cliente'}
                value={postEmailInput}
                onChange={e => setPostEmailInput(e.target.value)}
                className="input-field w-full bg-[#0a0a0a] border border-border rounded-lg px-3 py-2 text-sm text-white placeholder-zinc-600 no-drag"
              />
              <button
                onClick={handleSendEmail}
                disabled={sendingEmail || !postEmailInput.trim()}
                className="w-full flex items-center justify-center gap-2 bg-blue-600/15 hover:bg-blue-600/25 border border-blue-500/30 rounded-lg py-2.5 text-sm text-blue-300 disabled:opacity-40 transition-colors">
                <Mail size={15} /> {sendingEmail ? 'Enviando...' : 'Enviar por Email'}
              </button>
            </div>

            <div className="space-y-2">
              <input
                type="tel"
                placeholder="Teléfono WhatsApp (ej: 1155443322)"
                value={postPhoneInput}
                onChange={e => setPostPhoneInput(e.target.value)}
                className="input-field w-full bg-[#0a0a0a] border border-border rounded-lg px-3 py-2 text-sm text-white placeholder-zinc-600 no-drag"
              />
              <button
                onClick={handleSendWhatsApp}
                disabled={!postPhoneInput.trim()}
                className="w-full flex items-center justify-center gap-2 bg-green-600/15 hover:bg-green-600/25 border border-green-500/30 rounded-lg py-2.5 text-sm text-green-300 disabled:opacity-40 transition-colors">
                <MessageCircle size={15} /> Enviar por WhatsApp
              </button>
            </div>

            <button onClick={closeFacturaModal}
              className="w-full py-2 text-sm text-zinc-600 hover:text-zinc-400 transition-colors">
              Cerrar
            </button>
          </div>
        ) : (
          /* ── FORM PANEL ── */
          <>
            <div className="space-y-4">
              <div className="p-3 bg-violet-500/10 border border-violet-500/20 rounded-xl text-sm">
                <p className="text-violet-300 font-medium flex items-center gap-2"><ShieldCheck size={14} /> Total a facturar: <span className="text-white font-bold tabular-nums">{formatCurrency(total)}</span></p>
              </div>

              {/* Tipo comprobante */}
              <div>
                <label className="text-xs text-zinc-500 uppercase tracking-wider mb-1.5 block">Tipo de comprobante</label>
                {condFiscal === 'MONO' ? (
                  <div className="flex items-center gap-3 px-3 py-2.5 bg-violet-500/10 border border-violet-500/30 rounded-lg">
                    <ShieldCheck size={16} className="text-violet-400 shrink-0" />
                    <div>
                      <p className="text-sm text-white font-medium">Factura C — código 11</p>
                      <p className="text-xs text-zinc-500 mt-0.5">Único tipo habilitado para Monotributistas</p>
                    </div>
                  </div>
                ) : (
                  <div className="flex gap-2">
                    <button
                      onClick={() => setFacturaForm(f => ({ ...f, tipoCbte: 6, docTipo: 99, docNro: '', condFiscalReceptor: 'CF' }))}
                      className={cn('flex-1 py-2 rounded-lg text-sm border transition-colors text-center', facturaForm.tipoCbte === 6 ? 'border-violet-500 bg-violet-500/10 text-violet-300' : 'border-border text-zinc-400 hover:text-white')}
                    >
                      Factura B<br /><span className="text-xs opacity-60">CF / DNI / CUIT</span>
                    </button>
                    <button
                      onClick={() => setFacturaForm(f => ({ ...f, tipoCbte: 1, docTipo: 80, docNro: '', condFiscalReceptor: 'RI' }))}
                      className={cn('flex-1 py-2 rounded-lg text-sm border transition-colors text-center', facturaForm.tipoCbte === 1 ? 'border-violet-500 bg-violet-500/10 text-violet-300' : 'border-border text-zinc-400 hover:text-white')}
                    >
                      Factura A<br /><span className="text-xs opacity-60">Resp. Inscripto</span>
                    </button>
                  </div>
                )}
              </div>

              {/* Documento receptor — Factura A: CUIT obligatorio */}
              {facturaForm.tipoCbte === 1 && (
                <div>
                  <label className="text-xs text-zinc-500 uppercase tracking-wider mb-1.5 block">CUIT del receptor *</label>
                  <input
                    className="input-field w-full bg-[#0a0a0a] border border-border rounded-lg px-3 py-2 text-sm text-white placeholder-zinc-600 no-drag"
                    placeholder="CUIT sin guiones (ej: 20123456789)"
                    value={facturaForm.docNro}
                    onChange={e => setFacturaForm(f => ({ ...f, docNro: e.target.value }))}
                  />
                </div>
              )}

              {/* Documento receptor — Factura B o C: CF / DNI / CUIT opcional */}
              {(facturaForm.tipoCbte === 6 || facturaForm.tipoCbte === 11) && (
                <div>
                  <label className="text-xs text-zinc-500 uppercase tracking-wider mb-1.5 block">Documento receptor (opcional)</label>
                  <select
                    className="input-field w-full bg-[#0a0a0a] border border-border rounded-lg px-3 py-2 text-sm text-white no-drag mb-2"
                    value={facturaForm.docTipo}
                    onChange={e => setFacturaForm(f => ({ ...f, docTipo: Number(e.target.value), docNro: '', condFiscalReceptor: Number(e.target.value) === 80 ? 'RI' : 'CF' }))}
                  >
                    <option value={99}>Consumidor Final (sin datos)</option>
                    <option value={96}>DNI</option>
                    <option value={80}>CUIT</option>
                  </select>
                  {facturaForm.docTipo !== 99 && (
                    <input
                      className="input-field w-full bg-[#0a0a0a] border border-border rounded-lg px-3 py-2 text-sm text-white placeholder-zinc-600 no-drag"
                      placeholder={facturaForm.docTipo === 96 ? 'Número de DNI' : 'CUIT sin guiones'}
                      value={facturaForm.docNro}
                      onChange={e => setFacturaForm(f => ({ ...f, docNro: e.target.value }))}
                    />
                  )}
                  {/* Condición fiscal del receptor cuando hay CUIT */}
                  {facturaForm.docTipo === 80 && (
                    <select
                      className="input-field w-full bg-[#0a0a0a] border border-border rounded-lg px-3 py-2 text-sm text-white no-drag mt-2"
                      value={facturaForm.condFiscalReceptor}
                      onChange={e => setFacturaForm(f => ({ ...f, condFiscalReceptor: e.target.value }))}
                    >
                      <option value="RI">Responsable Inscripto</option>
                      <option value="MONO">Monotributista</option>
                      <option value="EX">IVA Exento</option>
                    </select>
                  )}
                </div>
              )}

              {/* AFIP error */}
              {facturaAfipError && (
                <div className="p-3 bg-red-500/10 border border-red-500/20 rounded-xl text-xs text-red-400 space-y-2">
                  <p className="font-medium mb-1">Error AFIP:</p>
                  {facturaAfipError.split('\n').map((line, i) => (
                    <p key={i} className="font-mono leading-relaxed">{line}</p>
                  ))}
                  <button
                    onClick={continueAsContingencia}
                    className="text-amber-400 hover:text-amber-300 underline pt-1 block"
                  >
                    Continuar sin CAE (contingencia)
                  </button>
                </div>
              )}
            </div>
            <div className="flex justify-end gap-3 mt-6 pt-4 border-t border-border">
              <button onClick={closeFacturaModal} disabled={facturando} className="px-4 py-2 text-sm text-zinc-400 hover:text-white rounded-lg hover:bg-white/5">Cancelar</button>
              <button
                onClick={confirmFactura}
                disabled={facturando || (facturaForm.tipoCbte === 1 && !facturaForm.docNro.trim())}
                className="no-drag px-5 py-2 bg-gradient-to-r from-violet-600 to-indigo-600 hover:from-violet-500 hover:to-indigo-500 disabled:opacity-50 text-white text-sm rounded-lg font-medium flex items-center gap-2"
              >
                <ShieldCheck size={14} className={facturando ? 'animate-pulse' : ''} />
                {facturando ? 'Comunicando con AFIP...' : 'Generar comprobante'}
              </button>
            </div>
          </>
        )}
      </Modal>

      {/* Modal: Post-INGRESAR — enviar ticket */}
      <Modal open={!!postSaleModal} onClose={() => setPostSaleModal(null)} title="Venta registrada" width="max-w-sm">
        {postSaleModal && (
          <div className="space-y-4">
            <div className="p-4 bg-green-500/10 border border-green-500/20 rounded-xl text-center">
              <CheckCircle size={28} className="text-green-400 mx-auto mb-2" />
              <p className="text-green-300 font-bold text-sm">
                {postSaleModal.sale_number || `#${postSaleModal.id}`} — {formatCurrency(postSaleModal.total)}
              </p>
              <p className="text-zinc-500 text-xs mt-1">Ticket sin CAE registrado</p>
            </div>

            <button onClick={() => { printTicketFetched(postSaleModal, biz); setPostSaleModal(null) }}
              className="w-full flex items-center justify-center gap-2 border border-border rounded-lg py-2.5 text-sm text-zinc-300 hover:text-white hover:border-zinc-500 transition-colors">
              <Printer size={15} /> Imprimir ticket
            </button>

            <div className="space-y-2">
              <input
                type="email"
                placeholder="Email del cliente"
                value={postSaleEmail}
                onChange={e => setPostSaleEmail(e.target.value)}
                className="input-field w-full bg-[#0a0a0a] border border-border rounded-lg px-3 py-2 text-sm text-white placeholder-zinc-600 no-drag"
              />
              <button
                onClick={handleSendTicketEmail}
                disabled={postSaleEmailSending || !postSaleEmail.trim()}
                className="w-full flex items-center justify-center gap-2 bg-blue-600/15 hover:bg-blue-600/25 border border-blue-500/30 rounded-lg py-2.5 text-sm text-blue-300 disabled:opacity-40 transition-colors">
                <Mail size={15} /> {postSaleEmailSending ? 'Enviando...' : 'Enviar por Email'}
              </button>
            </div>

            <div className="space-y-2">
              <input
                type="tel"
                placeholder="Teléfono WhatsApp (ej: 1155443322)"
                value={postSalePhone}
                onChange={e => setPostSalePhone(e.target.value)}
                className="input-field w-full bg-[#0a0a0a] border border-border rounded-lg px-3 py-2 text-sm text-white placeholder-zinc-600 no-drag"
              />
              <button
                onClick={handleSendTicketWhatsApp}
                disabled={!postSalePhone.trim()}
                className="w-full flex items-center justify-center gap-2 bg-green-600/15 hover:bg-green-600/25 border border-green-500/30 rounded-lg py-2.5 text-sm text-green-300 disabled:opacity-40 transition-colors">
                <MessageCircle size={15} /> Enviar por WhatsApp (+ PDF)
              </button>
            </div>

            <button onClick={() => setPostSaleModal(null)}
              className="w-full py-2 text-sm text-zinc-600 hover:text-zinc-400 transition-colors">
              Cerrar
            </button>
          </div>
        )}
      </Modal>

      {/* Modal: Opciones de ticket de cambio */}
      <Modal open={!!changeTicketModal} onClose={() => setChangeTicketModal(null)} title="Ticket de cambio" width="max-w-lg">
        {changeTicketModal && (
          <div className="space-y-4">
            {/* Opción A */}
            <div className="border border-border rounded-xl p-4">
              <div className="flex items-center gap-2 mb-1"><FileText size={15} className="text-accent" /><span className="font-semibold text-white text-sm">Ticket común</span></div>
              <p className="text-xs text-zinc-400 mb-3">Un solo ticket con todos los productos, con precios visibles.</p>
              <button onClick={() => { printChangeTicket(changeTicketModal, biz, { withPrices: true }); setChangeTicketModal(null) }}
                className="btn-primary w-full py-2 rounded-lg text-sm font-semibold">Imprimir ticket común</button>
            </div>
            {/* Opción B */}
            <div className="border border-border rounded-xl p-4">
              <div className="flex items-center gap-2 mb-1"><Gift size={15} className="text-accent" /><span className="font-semibold text-white text-sm">Tickets individuales (para regalo)</span></div>
              <p className="text-xs text-zinc-400 mb-3">Un ticket por producto, sin precio, con número y vencimiento. Se imprimen en impresora térmica (80mm).</p>
              <div className="space-y-1.5 max-h-52 overflow-y-auto mb-3">
                {(changeTicketModal.items || []).map((it, i) => (
                  <label key={i} className="flex items-center gap-2 text-sm text-zinc-300 cursor-pointer">
                    <input type="checkbox" checked={!!giftSel[i]} onChange={e => setGiftSel(s => ({ ...s, [i]: e.target.checked }))} />
                    <span className="flex-1">{it.product_name}{it.size ? ` · Talle ${it.size}` : ''}{it.color ? ` · ${it.color}` : ''}</span>
                    <span className="text-zinc-500 text-xs">x{it.quantity}</span>
                  </label>
                ))}
              </div>
              <div className="flex items-center justify-between mb-2">
                <button onClick={() => setGiftSel(Object.fromEntries((changeTicketModal.items || []).map((_, i) => [i, true])))}
                  className="text-xs text-accent hover:underline">Seleccionar todos</button>
                <span className="text-xs text-zinc-500">{Object.values(giftSel).filter(Boolean).length} seleccionado(s)</span>
              </div>
              <button disabled={giftBusy || Object.values(giftSel).filter(Boolean).length === 0}
                onClick={async () => {
                  const items = (changeTicketModal.items || []).filter((_, i) => giftSel[i])
                  if (!items.length) { toast.error('Seleccioná al menos un producto'); return }
                  setGiftBusy(true)
                  try {
                    const res = await api.changeTickets.createBatch({
                      saleId: changeTicketModal.id || null,
                      items: items.map(it => ({ product_id: it.product_id, product_name: it.product_name, size: it.size, color: it.color || '' })),
                    })
                    if (!res?.ok) { toast.error(res?.error || 'Error al generar tickets'); return }
                    printGiftTickets(res.tickets, biz)
                    toast.success(`${res.tickets.length} ticket(s) de cambio generados`)
                    setChangeTicketModal(null)
                  } catch (e) { toast.error(e.message || 'Error') }
                  finally { setGiftBusy(false) }
                }}
                className="btn-primary w-full py-2 rounded-lg text-sm font-semibold disabled:opacity-50">
                {giftBusy ? 'Generando...' : 'Generar tickets individuales'}</button>
            </div>
          </div>
        )}
      </Modal>

      {/* Modal: Cambio de producto */}
      <Modal open={exchangeModal} onClose={() => setExchangeModal(false)} title="Registrar cambio" width="max-w-3xl">
        <div className="space-y-4">
          {/* Client (optional) */}
          <div className="relative">
            <label className={labelCls}>Cliente (opcional)</label>
            {exchClient ? (
              <div className="flex items-center justify-between bg-[#0a0a0a] border border-border rounded-lg px-3 py-2">
                <span className="text-sm text-white">{exchClient.name}</span>
                <button onClick={() => { setExchClient(null); setExchClientSearch('') }}><X size={13} className="text-zinc-600 hover:text-white" /></button>
              </div>
            ) : (
              <>
                <input value={exchClientSearch} onChange={e => setExchClientSearch(e.target.value)}
                  placeholder="Buscar cliente..." className={inputCls}
                  onBlur={() => setTimeout(() => setExchClientResults([]), 150)} />
                <AnimatePresence>
                  {exchClientResults.length > 0 && (
                    <motion.div initial={{ opacity: 0, y: -4 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }}
                      className="absolute top-full left-0 right-0 mt-1 bg-card border border-border rounded-xl overflow-hidden z-30 shadow-xl">
                      {exchClientResults.map(c => (
                        <button key={c.id} onMouseDown={() => { setExchClient(c); setExchClientSearch(''); setExchClientResults([]) }}
                          className="w-full flex items-center justify-between px-4 py-2.5 hover:bg-white/5 text-left">
                          <span className="text-sm text-white">{c.name}</span>
                          <span className="text-xs text-zinc-500">{c.phone}</span>
                        </button>
                      ))}
                    </motion.div>
                  )}
                </AnimatePresence>
              </>
            )}
          </div>

          {/* N° de ticket de cambio (opcional) — valida vigencia */}
          <div>
            <label className={labelCls}>N° de ticket de cambio (opcional)</label>
            <div className="flex gap-2">
              <input value={exchTicketNum}
                onChange={e => { setExchTicketNum(e.target.value); setExchTicketMsg(null) }}
                placeholder="CAM-2026-0001" className={inputCls} />
              <button type="button"
                onClick={async () => {
                  const num = exchTicketNum.trim()
                  if (!num) return
                  const r = await api.changeTickets.lookup({ number: num }).catch(() => null)
                  if (!r) { setExchTicketMsg({ ok: false, error: 'Error al verificar' }); return }
                  setExchTicketMsg(r.ok ? { ok: true } : { ok: false, error: r.error })
                }}
                className="border border-border rounded-lg px-3 text-sm text-zinc-300 hover:text-white">Verificar</button>
            </div>
            {exchTicketMsg && (
              <p className={cn('text-xs mt-1', exchTicketMsg.ok ? 'text-green-400' : 'text-red-400')}>
                {exchTicketMsg.ok ? '✓ Ticket válido y vigente' : exchTicketMsg.error}
              </p>
            )}
          </div>

          <div className="grid md:grid-cols-2 gap-4">
            {renderExchSide('return')}
            {renderExchSide('new')}
          </div>

          {/* Diferencia */}
          <div className={cn('p-3 rounded-xl text-sm border',
            exchDiff > 0 ? 'bg-amber-500/10 border-amber-500/30 text-amber-300'
              : exchDiff < 0 ? 'bg-blue-500/10 border-blue-500/30 text-blue-300'
                : 'bg-zinc-800/50 border-border text-zinc-400')}>
            {exchDiff > 0
              ? `La clienta debe abonar ${formatCurrency(exchDiff)}`
              : exchDiff < 0
                ? `Se devuelve a la clienta ${formatCurrency(Math.abs(exchDiff))}`
                : 'Cambio sin diferencia'}
          </div>

          {/* Medio de pago cuando la clienta abona */}
          {exchDiff > 0 && (
            <div className="space-y-2">
              <label className={labelCls}>Medio de pago (diferencia)</label>
              <div className="flex flex-wrap gap-1.5">
                {paymentMethods.filter(m => !['Cuenta Corriente', 'Mercado Pago QR'].includes(m.id)).map(({ id }) => (
                  <button key={id} onClick={() => { setExchPayMethod(id); if (id !== 'Tarjeta Crédito') setExchInstallments(1) }}
                    className={cn('px-3 py-1.5 rounded-lg text-xs border transition-colors',
                      exchPayMethod === id ? 'border-accent bg-accent/10 text-white' : 'border-border text-zinc-500 hover:text-zinc-300')}>
                    {id}
                  </button>
                ))}
              </div>
              {exchPayMethod === 'Tarjeta Crédito' && (
                <div className="flex flex-wrap gap-1.5">
                  {[1, 3, 6, 12].map(n => (
                    <button key={n} onClick={() => setExchInstallments(n)}
                      className={cn('px-2.5 py-1 rounded-lg text-xs border transition-colors',
                        exchInstallments === n ? 'border-accent bg-accent/10 text-white' : 'border-border text-zinc-500 hover:text-zinc-300')}>
                      {n} cuota{n > 1 ? 's' : ''}{!listaEfectivo && (surcharges[getSurchargeKey('Tarjeta Crédito', n)] ?? 0) > 0 ? ` +${surcharges[getSurchargeKey('Tarjeta Crédito', n)]}%` : ''}
                    </button>
                  ))}
                </div>
              )}
              {/* Desglose */}
              <div className="p-3 rounded-xl bg-zinc-800/50 border border-border text-sm space-y-1">
                <div className="flex justify-between text-zinc-400"><span>Diferencia base</span><span className="tabular-nums">{formatCurrency(exchDiff)}</span></div>
                {exchSurchargeAmt > 0 && !listaEfectivo && (
                  <div className="flex justify-between text-amber-400"><span>Recargo {exchPayMethod === 'Tarjeta Crédito' ? `(${exchInstallments}c) ` : ''}({exchSurchargeRate}%)</span><span className="tabular-nums">+{formatCurrency(exchSurchargeAmt)}</span></div>
                )}
                <div className="flex justify-between text-white font-semibold border-t border-border pt-1"><span>Total a abonar</span><span className="tabular-nums">{formatCurrency(exchTotalToPay)}</span></div>
              </div>
            </div>
          )}

          {/* Cómo devolver la diferencia */}
          {exchDiff < 0 && (
            <div>
              <label className={labelCls}>Devolución a la clienta</label>
              <div className="flex flex-wrap gap-1.5">
                <button onClick={() => setExchRefundMode('cash')}
                  className={cn('px-3 py-1.5 rounded-lg text-xs border transition-colors',
                    exchRefundMode === 'cash' ? 'border-accent bg-accent/10 text-white' : 'border-border text-zinc-500 hover:text-zinc-300')}>
                  Efectivo (egreso de caja)
                </button>
                <button onClick={() => setExchRefundMode('credit')} disabled={!exchClient}
                  title={!exchClient ? 'Seleccioná una clienta para acreditar a su cuenta' : ''}
                  className={cn('px-3 py-1.5 rounded-lg text-xs border transition-colors disabled:opacity-40',
                    exchRefundMode === 'credit' ? 'border-accent bg-accent/10 text-white' : 'border-border text-zinc-500 hover:text-zinc-300')}>
                  Acreditar a cuenta
                </button>
              </div>
            </div>
          )}

          <div>
            <label className={labelCls}>Notas (opcional)</label>
            <input value={exchNotes} onChange={e => setExchNotes(e.target.value)}
              placeholder="Motivo del cambio..." className={inputCls} />
          </div>

          <div className="flex justify-end gap-3 pt-4 border-t border-border">
            <button onClick={() => setExchangeModal(false)} className="px-4 py-2 text-sm text-zinc-400 hover:text-white rounded-lg hover:bg-white/5">Cancelar</button>
            <button onClick={confirmExchange} disabled={exchProcessing}
              className="no-drag btn-primary px-5 py-2 text-sm rounded-lg font-medium disabled:opacity-40 flex items-center gap-2">
              <ArrowLeftRight size={14} className={exchProcessing ? 'animate-spin' : ''} />
              {exchProcessing ? 'Registrando...' : 'Registrar cambio'}
            </button>
          </div>
        </div>
      </Modal>

      {/* Modal: Devolución */}
      <Modal open={returnModal} onClose={() => setReturnModal(false)} title="Registrar devolución" width="max-w-lg">
        <div className="space-y-4">
          {/* Sale search */}
          <div>
            <label className={labelCls}>Número de venta</label>
            <div className="flex gap-2">
              <input value={retSaleSearch} onChange={e => setRetSaleSearch(e.target.value)}
                onKeyDown={e => e.key === 'Enter' && searchReturnSale()}
                placeholder="Ej: 42 ó VTA-0042" className={cn(inputCls, 'flex-1')} />
              <button onClick={searchReturnSale} disabled={retSaleLoading}
                className="no-drag px-4 py-2 bg-accent/10 border border-accent/30 text-accent rounded-lg text-sm hover:bg-accent/20 transition-colors disabled:opacity-40">
                {retSaleLoading ? '...' : 'Buscar'}
              </button>
            </div>
          </div>

          {/* Sale items */}
          {retSaleData && (
            <div className="space-y-3">
              <div className="p-3 bg-[#0a0a0a] border border-border rounded-xl text-xs text-zinc-400">
                <div className="flex justify-between">
                  <span>{retSaleData.sale_number || `#${retSaleData.id}`}</span>
                  <span>{retSaleData.client_name || 'Sin cliente'}</span>
                  <span className="text-white font-medium">{formatCurrency(retSaleData.total)}</span>
                </div>
              </div>
              <div>
                <label className={labelCls}>Seleccioná los productos a devolver</label>
                <div className="space-y-1.5 max-h-40 overflow-y-auto">
                  {retSaleData.items?.map((it, i) => (
                    <button key={i} onClick={() => toggleRetItem(i)}
                      className={cn('w-full flex items-center justify-between px-3 py-2 rounded-lg border text-sm transition-colors text-left',
                        retSelectedItems.has(i) ? 'border-accent bg-accent/10 text-white' : 'border-border text-zinc-400 hover:border-zinc-600')}>
                      <span>{it.product_name} T.{it.size} ×{it.quantity}</span>
                      <span className="text-xs tabular-nums">{formatCurrency(it.unit_price * it.quantity)}</span>
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* Reason */}
          <div>
            <label className={labelCls}>Motivo *</label>
            <input value={retReason} onChange={e => setRetReason(e.target.value)}
              placeholder="Ej: Producto defectuoso, talle incorrecto..." className={inputCls} />
          </div>

          {/* Resolution */}
          <div>
            <label className={labelCls}>Resolución</label>
            <div className="flex gap-2">
              {[
                { id: 'cash', label: 'Efectivo' },
                { id: 'credit', label: 'Cta. Cte.' },
                { id: 'nota', label: 'Nota crédito' },
              ].map(({ id, label }) => (
                <button key={id} onClick={() => setRetResolution(id)}
                  className={cn('flex-1 py-2 rounded-lg text-xs border transition-colors',
                    retResolution === id ? 'border-accent bg-accent/10 text-white' : 'border-border text-zinc-500 hover:text-zinc-300')}>
                  {label}
                </button>
              ))}
            </div>
          </div>

          <div className="flex justify-end gap-3 pt-4 border-t border-border">
            <button onClick={() => setReturnModal(false)} className="px-4 py-2 text-sm text-zinc-400 hover:text-white rounded-lg hover:bg-white/5">Cancelar</button>
            <button onClick={confirmReturn} disabled={retProcessing || !retSaleData || retSelectedItems.size === 0 || !retReason.trim()}
              className="no-drag btn-primary px-5 py-2 text-sm rounded-lg font-medium disabled:opacity-40 flex items-center gap-2">
              <RotateCcw size={14} className={retProcessing ? 'animate-spin' : ''} />
              {retProcessing ? 'Registrando...' : 'Confirmar devolución'}
            </button>
          </div>
        </div>
      </Modal>

      {/* Modal: Anular venta */}
      <Modal open={!!voidModal} onClose={() => setVoidModal(null)} title="Anular venta" width="max-w-sm">
        {voidModal && (
          <div className="space-y-4">
            <div className="p-3 bg-red-500/10 border border-red-500/20 rounded-xl text-sm">
              <p className="text-red-400 font-medium">Venta {voidModal.sale_number || `#${voidModal.id}`} — {formatCurrency(voidModal.total)}</p>
              <p className="text-zinc-400 text-xs mt-1">El stock de los productos será restaurado automáticamente.</p>
            </div>
            <div>
              <label className="text-xs text-zinc-500 uppercase tracking-wider mb-1.5 block">Motivo de anulación *</label>
              <textarea
                className="input-field w-full bg-[#0a0a0a] border border-border rounded-lg px-3 py-2 text-sm text-white placeholder-zinc-600 no-drag resize-none"
                rows={3}
                placeholder="Ej: Error en precio, devolución del cliente..."
                value={voidReason}
                onChange={e => setVoidReason(e.target.value)}
                autoFocus
              />
            </div>
          </div>
        )}
        <div className="flex justify-end gap-3 mt-6 pt-4 border-t border-border">
          <button onClick={() => setVoidModal(null)} className="px-4 py-2 text-sm text-zinc-400 hover:text-white rounded-lg hover:bg-white/5">Cancelar</button>
          <button onClick={confirmVoid} disabled={voiding || !voidReason.trim()}
            className="no-drag px-5 py-2 bg-red-600 hover:bg-red-500 disabled:opacity-50 text-white text-sm rounded-lg font-medium">
            {voiding ? 'Anulando...' : 'Confirmar anulación'}
          </button>
        </div>
      </Modal>

      {/* ── Modal: elegir precio (normal vs. precio de lista) ── */}
      <Modal open={!!priceChoice} onClose={() => setPriceChoice(null)} title="¿Qué precio usás?" width="max-w-sm">
        {priceChoice && (
          <div className="space-y-4">
            <p className="text-sm text-zinc-300">
              <span className="font-medium text-white">{priceChoice.productName}</span>
              {hasRealSize(priceChoice.size) ? <span className="text-zinc-500"> · T.{priceChoice.size}</span> : null}
            </p>
            <div className="grid grid-cols-1 gap-3">
              <button
                onClick={() => priceChoice.onPick('normal')}
                className="no-drag flex items-center justify-between px-4 py-3 rounded-xl border border-border bg-[#0a0a0a] hover:border-accent/50 hover:bg-accent/5 transition-colors text-left">
                <span className="text-sm text-zinc-300">Precio normal</span>
                <span className="text-lg font-bold text-white tabular-nums">{formatCurrency(priceChoice.normal)}</span>
              </button>
              <button
                onClick={() => priceChoice.onPick('tarjeta')}
                className="no-drag flex items-center justify-between px-4 py-3 rounded-xl border border-accent/40 bg-accent/10 hover:bg-accent/20 transition-colors text-left">
                <span className="text-sm text-accent font-medium">Precio de lista</span>
                <span className="text-lg font-bold text-accent tabular-nums">{formatCurrency(priceChoice.tarjeta)}</span>
              </button>
            </div>
            <button onClick={() => setPriceChoice(null)}
              className="w-full text-xs text-zinc-500 hover:text-zinc-300 no-drag pt-1">Cancelar</button>
          </div>
        )}
      </Modal>

      {/* ── Modal: Mercado Pago QR ── */}
      {mpModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm">
          <div className="bg-card border border-border rounded-2xl p-8 w-full max-w-sm mx-4 text-center shadow-2xl">
            {!mpSuccess ? (
              <>
                <div className="flex items-center justify-center w-16 h-16 rounded-2xl bg-blue-500/10 border border-blue-500/20 mx-auto mb-5">
                  <QrCode size={32} className="text-blue-400" />
                </div>
                <h2 className="text-lg font-bold text-white mb-1">Esperando pago con Mercado Pago</h2>
                <p className="text-3xl font-bold text-accent tabular-nums my-4">{formatCurrency(mpPendingAmount)}</p>
                <p className="text-sm text-zinc-400 mb-6">Pedile al cliente que escanee el QR del local</p>

                {mpError ? (
                  <div className="bg-red-500/10 border border-red-500/20 rounded-xl p-4 mb-5">
                    <p className="text-sm text-red-400">{mpError}</p>
                    <button
                      onClick={async () => {
                        setMpError('')
                        setMpTimeLeft(300)
                        const orderRes = await api.mp.createOrder({
                          amount: mpPendingAmount,
                          externalReference: `DELPA-${Date.now()}`,
                        })
                        if (!orderRes?.ok) {
                          setMpError(`Error al crear orden: ${orderRes?.error || 'Error'}`)
                          return
                        }
                        const newOrderId = orderRes.order_id
                        setMpOrderId(newOrderId)
                        startMpPolling(newOrderId)
                      }}
                      className="mt-3 text-xs text-blue-400 hover:text-blue-300 underline"
                    >
                      Reintentar
                    </button>
                  </div>
                ) : (
                  <div className="flex items-center justify-center gap-3 mb-5">
                    <Loader2 size={18} className="text-blue-400 animate-spin" />
                    <div className="flex items-center gap-1.5 text-sm text-zinc-400">
                      <Clock size={14} />
                      <span className="tabular-nums font-mono">
                        {String(Math.floor(mpTimeLeft / 60)).padStart(2, '0')}:{String(mpTimeLeft % 60).padStart(2, '0')}
                      </span>
                    </div>
                  </div>
                )}

                <button
                  onClick={cancelMpModal}
                  className="w-full py-2.5 text-sm text-zinc-500 hover:text-white border border-border hover:border-zinc-500 rounded-xl transition-colors"
                >
                  Cancelar
                </button>
              </>
            ) : (
              <>
                <div className="flex items-center justify-center w-16 h-16 rounded-full bg-green-500/15 border border-green-500/30 mx-auto mb-5">
                  <CheckCircle size={36} className="text-green-400" />
                </div>
                <h2 className="text-xl font-bold text-white mb-1">¡Pago recibido!</h2>
                <p className="text-3xl font-bold text-green-400 tabular-nums my-4">{formatCurrency(mpSuccess.amount)}</p>
                {mpSuccess.payerName && (
                  <p className="text-sm text-zinc-300 mb-1">{mpSuccess.payerName}</p>
                )}
                {mpSuccess.payerEmail && (
                  <p className="text-xs text-zinc-500 mb-3">{mpSuccess.payerEmail}</p>
                )}
                <p className="text-xs text-zinc-600 font-mono mb-5">ID: {mpSuccess.id}</p>
                <p className="text-xs text-zinc-500">Completando venta automáticamente...</p>
              </>
            )}
          </div>
        </div>
      )}

      {/* ── Multi-scan confirm modal ── */}
      {multiScanConfirm && (
        <div className="fixed inset-0 z-[210] flex items-center justify-center bg-black/60 backdrop-blur-sm"
          onClick={() => setMultiScanConfirm(null)}>
          <div className="bg-[#111] border border-border rounded-2xl p-6 w-80 shadow-2xl"
            onClick={e => e.stopPropagation()}>
            <p className="text-white font-semibold text-sm mb-1">Escaneo múltiple detectado</p>
            <p className="text-zinc-400 text-xs mb-4">
              Escaneaste <span className="text-accent font-bold">{multiScanConfirm.name} T.{multiScanConfirm.sz}</span> {multiScanConfirm.count} veces.
            </p>
            <div className="flex gap-2">
              <button
                onClick={() => {
                  setMultiScanConfirm(null)
                  bcMultiRef.current = { code: null, count: 0, ts: 0 }
                }}
                className="flex-1 btn-primary py-2 rounded-xl text-sm"
              >
                Sí, agregar {multiScanConfirm.count} u.
              </button>
              <button
                onClick={() => {
                  setCart(c => c.map(it => it.key === multiScanConfirm.key ? { ...it, qty: 1 } : it))
                  setMultiScanConfirm(null)
                  bcMultiRef.current = { code: null, count: 0, ts: 0 }
                }}
                className="flex-1 py-2 rounded-xl text-sm border border-border text-zinc-400 hover:text-white"
              >
                No, solo 1
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── Waitlist modal (no stock, offer to add to waitlist) ── */}
      {waitlistModal && (
        <div className="fixed inset-0 z-[210] flex items-center justify-center bg-black/60 backdrop-blur-sm"
          onClick={() => setWaitlistModal(null)}>
          <div className="bg-[#111] border border-border rounded-2xl p-6 w-80 shadow-2xl"
            onClick={e => e.stopPropagation()}>
            <p className="text-amber-400 font-semibold text-sm mb-1">Sin stock disponible</p>
            <p className="text-zinc-400 text-xs mb-4">
              <span className="text-white">{waitlistModal.product?.name}</span>
              {waitlistModal.size ? ` T.${waitlistModal.size}` : ''} no tiene stock.
              ¿Agregar a la lista de espera?
            </p>
            <div className="flex gap-2">
              <button
                onClick={() => {
                  setWaitlistModal(null)
                  window.location.href = '#/pedidos?waitlist=1'
                }}
                className="flex-1 btn-primary py-2 rounded-xl text-sm"
              >
                Ir a Lista de espera
              </button>
              <button onClick={() => setWaitlistModal(null)}
                className="flex-1 py-2 rounded-xl text-sm border border-border text-zinc-400 hover:text-white">
                Cerrar
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── Size picker modal (barcode scan with multiple sizes) ── */}
      {sizePickModal && (
        <div className="fixed inset-0 z-[200] flex items-center justify-center bg-black/70 backdrop-blur-sm"
          onClick={() => setSizePickModal(null)}>
          <div className="bg-[#111] border border-border rounded-2xl p-6 w-80 shadow-2xl"
            onClick={e => e.stopPropagation()}>
            <div className="flex items-center justify-between mb-1">
              <h3 className="text-white font-semibold text-sm">Seleccioná el talle</h3>
              <button onClick={() => setSizePickModal(null)} className="text-zinc-500 hover:text-white">
                <X size={16} />
              </button>
            </div>
            <p className="text-zinc-500 text-xs mb-4 truncate">{sizePickModal.product.name}{sizePickModal.product.color ? ` · ${sizePickModal.product.color}` : ''}</p>
            <div className="flex flex-wrap gap-2">
              {sizePickModal.sizes.map(sz => (
                <button
                  key={sz.size}
                  onClick={() => { addItemDirect(sizePickModal.product, sz.size); setSizePickModal(null) }}
                  className="flex flex-col items-center justify-center w-16 h-14 rounded-xl border border-border bg-white/[0.04] hover:border-accent hover:bg-accent/10 hover:text-accent transition-all text-white"
                >
                  <span className="text-sm font-bold">{sz.size}</span>
                  <span className="text-[10px] text-zinc-500">{sz.stock} u.</span>
                </button>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
