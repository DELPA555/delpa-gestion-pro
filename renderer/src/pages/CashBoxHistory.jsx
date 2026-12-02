import { useEffect, useState, useCallback, useMemo } from 'react'
import { toast } from 'sonner'
import { History, RefreshCw } from 'lucide-react'
import { api } from '@/lib/api'
import { cn } from '@/lib/utils'
import PageHeader from '@/components/shared/PageHeader'
import HelpButton from '@/components/HelpButton'
import EmptyState from '@/components/shared/EmptyState'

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
                <tr key={r.id} className="border-t border-border hover:bg-white/[0.02]">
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
    </div>
  )
}
