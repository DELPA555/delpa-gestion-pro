import { useEffect, useState, useCallback, useMemo } from 'react'
import { toast } from 'sonner'
import { History, RefreshCw, Mail, Printer } from 'lucide-react'
import { api } from '@/lib/api'
import { cn } from '@/lib/utils'
import PageHeader from '@/components/shared/PageHeader'
import HelpButton from '@/components/HelpButton'
import EmptyState from '@/components/shared/EmptyState'
import Modal from '@/components/shared/Modal'
import { generateReportHTML } from '@/lib/cashboxReport'

const fmtARS = (n) =>
  new Intl.NumberFormat('es-AR', { style: 'currency', currency: 'ARS', minimumFractionDigits: 0, maximumFractionDigits: 0 }).format(Number(n) || 0)

// ISO → "02/12/2026 14:30"
function fmtFecha(iso) {
  if (!iso) return '—'
  const d = new Date(iso)
  if (isNaN(d.getTime())) return String(iso)
  const p = (x) => String(x).padStart(2, '0')
  return `${p(d.getDate())}/${p(d.getMonth() + 1)}/${d.getFullYear()} ${p(d.getHours())}:${p(d.getMinutes())}`
}
// ISO → "hh:mm" local
function fmtHora(iso) {
  const d = new Date(iso)
  if (isNaN(d.getTime())) return '—'
  const p = (x) => String(x).padStart(2, '0')
  return `${p(d.getHours())}:${p(d.getMinutes())}`
}
// ISO → "yyyy-mm-dd" en hora local (para comparar contra los inputs de fecha)
function diaLocal(iso) {
  const d = new Date(iso)
  if (isNaN(d.getTime())) return ''
  const p = (x) => String(x).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`
}

export default function CashBoxHistory() {
  const [rows, setRows] = useState([])
  const [loading, setLoading] = useState(true)
  const [desde, setDesde] = useState('')
  const [hasta, setHasta] = useState('')
  // Panel de detalle del cierre seleccionado (v3.3.8)
  const [sel, setSel] = useState(null)          // fila del historial clickeada
  const [detail, setDetail] = useState(null)    // api.cashbox.report(cashboxId) → ventas, etc.
  const [detailLoading, setDetailLoading] = useState(false)
  const [sending, setSending] = useState(false)

  const load = useCallback(async () => {
    setLoading(true)
    try {
      setRows(await api.cashbox.closesHistory() || [])
    } catch (e) {
      toast.error('No se pudo cargar el historial: ' + (e?.message || e))
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => { load() }, [load])

  // Al abrir el detalle, si el cierre tiene cashboxId (v3.3.8+) traemos el informe completo
  // (ventas del turno + datos para imprimir). Los cierres viejos no lo tienen → solo campos.
  const openDetail = useCallback(async (row) => {
    setSel(row)
    setDetail(null)
    if (!row?.cashboxId) return
    setDetailLoading(true)
    try {
      setDetail(await api.cashbox.report(row.cashboxId))
    } catch (e) {
      toast.error('No se pudo cargar el detalle: ' + (e?.message || e))
    } finally {
      setDetailLoading(false)
    }
  }, [])

  const closeDetail = () => { setSel(null); setDetail(null); setDetailLoading(false) }

  const sendByEmail = async () => {
    if (!sel?.cashboxId) return
    setSending(true)
    try {
      const res = await api.email.sendReport(sel.cashboxId)
      if (res?.ok) toast.success('Informe de cierre enviado por email')
      else toast.error(res?.error || 'No se pudo enviar el informe')
    } catch (e) { toast.error(e?.message || 'Error al enviar') }
    finally { setSending(false) }
  }

  const printReport = async () => {
    if (!sel?.cashboxId) return
    try {
      const [data, biz] = await Promise.all([
        detail ? Promise.resolve(detail) : api.cashbox.report(sel.cashboxId),
        api.settings.getAll(),
      ])
      if (!data) return toast.error('No se pudo cargar el informe')
      const html = generateReportHTML(data, biz)
      const w = window.open('', '_blank', 'width=960,height=700')
      w.document.write(html); w.document.close(); w.focus()
    } catch { toast.error('Error al generar el informe') }
  }

  const filtered = useMemo(() => {
    return rows.filter((r) => {
      const d = diaLocal(r.fechaCierre)
      if (desde && d < desde) return false
      if (hasta && d > hasta) return false
      return true
    })
  }, [rows, desde, hasta])

  const totals = useMemo(() => {
    const acc = { totalVentas: 0, efectivo: 0, tarjeta: 0, otros: 0, cambioInicial: 0, efectivoNeto: 0, efectivoEsperado: 0, diferencia: 0, cantidadVentas: 0 }
    for (const r of filtered) {
      acc.totalVentas += Number(r.totalVentas) || 0
      acc.efectivo += Number(r.efectivo) || 0
      acc.tarjeta += Number(r.tarjeta) || 0
      acc.otros += Number(r.otros) || 0
      acc.cambioInicial += Number(r.cambioInicial) || 0
      acc.efectivoNeto += Number(r.efectivoNeto) || 0
      acc.efectivoEsperado += Number(r.efectivoEsperado) || 0
      acc.diferencia += Number(r.diferencia) || 0
      acc.cantidadVentas += Number(r.cantidadVentas) || 0
    }
    return acc
  }, [filtered])

  const diffCls = (n) => (Number(n) >= 0 ? 'text-emerald-400' : 'text-red-400')

  // Fila del grid de detalle
  const Field = ({ label, value, cls }) => (
    <div className="flex justify-between gap-3 py-1.5 border-b border-border/60">
      <span className="text-zinc-500">{label}</span>
      <span className={cn('text-zinc-200 font-medium text-right', cls)}>{value}</span>
    </div>
  )

  return (
    <div className="p-6">
      <PageHeader
        title="Historial de cierres de caja"
        subtitle="Detalle completo de cada cierre: ventas, medios de pago y diferencias"
        actions={
          <>
            <HelpButton />
            <button onClick={load} disabled={loading}
              className="no-drag flex items-center gap-2 px-3 py-2 text-sm rounded-lg border border-border text-zinc-300 hover:text-white hover:bg-white/5 disabled:opacity-50">
              <RefreshCw size={15} className={loading ? 'animate-spin' : ''} /> Actualizar
            </button>
          </>
        }
      />

      {/* Filtro por rango de fechas */}
      <div className="flex flex-wrap items-end gap-3 mb-5">
        <div>
          <label className="block text-[11px] text-zinc-500 mb-1 uppercase tracking-wide">Desde</label>
          <input type="date" value={desde} onChange={(e) => setDesde(e.target.value)}
            className="bg-[#0b0b0d] border border-border rounded-lg px-3 py-2 text-sm text-zinc-200" />
        </div>
        <div>
          <label className="block text-[11px] text-zinc-500 mb-1 uppercase tracking-wide">Hasta</label>
          <input type="date" value={hasta} onChange={(e) => setHasta(e.target.value)}
            className="bg-[#0b0b0d] border border-border rounded-lg px-3 py-2 text-sm text-zinc-200" />
        </div>
        {(desde || hasta) && (
          <button onClick={() => { setDesde(''); setHasta('') }}
            className="no-drag px-3 py-2 text-sm rounded-lg border border-border text-zinc-400 hover:text-white hover:bg-white/5">
            Limpiar
          </button>
        )}
        <div className="ml-auto text-sm text-zinc-500 self-center">
          {filtered.length} {filtered.length === 1 ? 'cierre' : 'cierres'}
        </div>
      </div>

      {loading ? (
        <div className="text-zinc-500 text-sm">Cargando…</div>
      ) : filtered.length === 0 ? (
        <EmptyState icon={History} title="Sin cierres" subtitle="Los cierres de caja aparecerán acá a medida que cierres la caja." />
      ) : (
        <div className="overflow-x-auto rounded-xl border border-border">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-[11px] uppercase tracking-wide text-zinc-500 bg-white/[0.02]">
                <th className="text-left font-medium px-3 py-2.5">Fecha cierre</th>
                <th className="text-left font-medium px-3 py-2.5">Turno</th>
                <th className="text-right font-medium px-3 py-2.5">Ventas tot.</th>
                <th className="text-right font-medium px-3 py-2.5">Efectivo</th>
                <th className="text-right font-medium px-3 py-2.5">Tarjeta</th>
                <th className="text-right font-medium px-3 py-2.5">Otros</th>
                <th className="text-right font-medium px-3 py-2.5">Cambio ini.</th>
                <th className="text-right font-medium px-3 py-2.5">Efvo. neto</th>
                <th className="text-right font-medium px-3 py-2.5">Esperado</th>
                <th className="text-right font-medium px-3 py-2.5">Diferencia</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((r) => (
                <tr key={r.id} onClick={() => openDetail(r)} title="Ver detalle del cierre"
                  className="border-t border-border hover:bg-white/[0.04] cursor-pointer">
                  <td className="px-3 py-2.5 text-zinc-200 whitespace-nowrap">{fmtFecha(r.fechaCierre)}</td>
                  <td className="px-3 py-2.5 text-zinc-400">{r.turno || '—'}</td>
                  <td className="px-3 py-2.5 text-right text-zinc-200">{fmtARS(r.totalVentas)}</td>
                  <td className="px-3 py-2.5 text-right text-zinc-300">{fmtARS(r.efectivo)}</td>
                  <td className="px-3 py-2.5 text-right text-zinc-300">{fmtARS(r.tarjeta)}</td>
                  <td className="px-3 py-2.5 text-right text-zinc-300">{fmtARS(r.otros)}</td>
                  <td className="px-3 py-2.5 text-right text-zinc-400">{fmtARS(r.cambioInicial)}</td>
                  <td className="px-3 py-2.5 text-right text-zinc-300">{fmtARS(r.efectivoNeto)}</td>
                  <td className="px-3 py-2.5 text-right text-zinc-300">{fmtARS(r.efectivoEsperado)}</td>
                  <td className={cn('px-3 py-2.5 text-right font-semibold', diffCls(r.diferencia))}>{fmtARS(r.diferencia)}</td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr className="border-t-2 border-border bg-white/[0.03] font-semibold text-zinc-200">
                <td className="px-3 py-3" colSpan={2}>TOTAL ({filtered.length})</td>
                <td className="px-3 py-3 text-right">{fmtARS(totals.totalVentas)}</td>
                <td className="px-3 py-3 text-right">{fmtARS(totals.efectivo)}</td>
                <td className="px-3 py-3 text-right">{fmtARS(totals.tarjeta)}</td>
                <td className="px-3 py-3 text-right">{fmtARS(totals.otros)}</td>
                <td className="px-3 py-3 text-right">{fmtARS(totals.cambioInicial)}</td>
                <td className="px-3 py-3 text-right">{fmtARS(totals.efectivoNeto)}</td>
                <td className="px-3 py-3 text-right">{fmtARS(totals.efectivoEsperado)}</td>
                <td className={cn('px-3 py-3 text-right', diffCls(totals.diferencia))}>{fmtARS(totals.diferencia)}</td>
              </tr>
            </tfoot>
          </table>
        </div>
      )}

      {/* Detalle del cierre */}
      <Modal open={!!sel} onClose={closeDetail} title={sel ? `Cierre — ${fmtFecha(sel.fechaCierre)}${sel.turno ? ` · Turno ${sel.turno}` : ''}` : ''} width="max-w-3xl">
        {sel && (
          <div className="space-y-5">
            {/* Campos del cierre */}
            <div className="grid sm:grid-cols-2 gap-x-8 gap-y-0 text-sm">
              <Field label="Apertura" value={fmtFecha(sel.fechaApertura)} />
              <Field label="Cierre" value={fmtFecha(sel.fechaCierre)} />
              <Field label="Turno" value={sel.turno || '—'} />
              <Field label="Cantidad de ventas" value={sel.cantidadVentas || 0} />
              <Field label="Ventas totales" value={fmtARS(sel.totalVentas)} />
              <Field label="Gastos en efectivo" value={fmtARS(sel.gastos)} cls="text-red-400" />
              <Field label="Efectivo" value={fmtARS(sel.efectivo)} />
              <Field label="Tarjeta" value={fmtARS(sel.tarjeta)} />
              <Field label="Otros medios" value={fmtARS(sel.otros)} />
              <Field label="Ganancia neta" value={fmtARS((Number(sel.totalVentas) || 0) - (Number(sel.gastos) || 0))} cls="text-emerald-400" />
              <Field label="Cambio inicial" value={fmtARS(sel.cambioInicial)} />
              <Field label="Efectivo declarado" value={fmtARS(sel.efectivoDeclarado)} />
              <Field label="Efectivo neto" value={fmtARS(sel.efectivoNeto)} />
              <Field label="Efectivo esperado" value={fmtARS(sel.efectivoEsperado)} />
              <Field label="Diferencia" value={fmtARS(sel.diferencia)} cls={diffCls(sel.diferencia)} />
              <Field label="Transferido a Caja Grande" value={fmtARS(sel.transferido)} />
            </div>

            {/* Ventas del turno */}
            <div>
              <p className="text-xs uppercase tracking-wide text-zinc-500 mb-2">Ventas del turno</p>
              {!sel.cashboxId ? (
                <p className="text-xs text-zinc-600 bg-white/[0.02] border border-border rounded-lg px-3 py-2">
                  El detalle de ventas, el envío por email y la impresión están disponibles para cierres hechos con la versión 3.3.8 o posterior.
                </p>
              ) : detailLoading ? (
                <p className="text-sm text-zinc-500">Cargando ventas…</p>
              ) : !detail || !(detail.allSales || []).length ? (
                <p className="text-sm text-zinc-600">Sin ventas registradas en este turno.</p>
              ) : (
                <div className="max-h-64 overflow-y-auto rounded-lg border border-border">
                  <table className="w-full text-sm">
                    <thead className="sticky top-0 bg-[#0b0b0d]">
                      <tr className="text-[11px] uppercase tracking-wide text-zinc-500">
                        <th className="text-left font-medium px-3 py-2">N° Venta</th>
                        <th className="text-left font-medium px-3 py-2">Hora</th>
                        <th className="text-left font-medium px-3 py-2">Cliente</th>
                        <th className="text-left font-medium px-3 py-2">Método</th>
                        <th className="text-right font-medium px-3 py-2">Total</th>
                      </tr>
                    </thead>
                    <tbody>
                      {detail.allSales.map((s) => (
                        <tr key={s.id} className="border-t border-border/60">
                          <td className="px-3 py-2 text-zinc-300">{s.sale_number || '#' + s.id}</td>
                          <td className="px-3 py-2 text-zinc-500">{fmtHora(s.created_at)}</td>
                          <td className="px-3 py-2 text-zinc-400">{s.client_name || '—'}</td>
                          <td className="px-3 py-2 text-zinc-400">{s.payment_method}{s.installments > 1 ? ` (${s.installments}c)` : ''}</td>
                          <td className="px-3 py-2 text-right text-zinc-200">{fmtARS(s.total)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            {/* Acciones */}
            <div className="flex flex-wrap justify-end gap-2 pt-1 border-t border-border">
              <button onClick={sendByEmail} disabled={!sel.cashboxId || sending}
                className="no-drag flex items-center gap-2 px-4 py-2 text-sm border border-border rounded-lg text-zinc-300 hover:text-white hover:border-accent transition-colors disabled:opacity-40">
                <Mail size={14} className={sending ? 'animate-pulse' : ''} /> {sending ? 'Enviando…' : 'Enviar por email'}
              </button>
              <button onClick={printReport} disabled={!sel.cashboxId}
                className="no-drag flex items-center gap-2 px-4 py-2 text-sm border border-border rounded-lg text-zinc-300 hover:text-white hover:border-zinc-500 transition-colors disabled:opacity-40">
                <Printer size={14} /> Imprimir
              </button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  )
}
