// Informe A4 del cierre de caja (HTML imprimible). Extraído de CashBox.jsx (v3.3.8) para
// reutilizarlo también en el detalle del Historial de cierres (CashBoxHistory.jsx).
// `data` es lo que devuelve api.cashbox.report(cashboxId); `biz` lo que devuelve api.settings.getAll().
export function generateReportHTML(data, biz) {
  const { cashbox: cb, byMethod, allSales, voidedSales, expenses, manualMovements = [], totalSales, totalExpenses, cashExpenses = 0, totalManualIngresos = 0, totalManualEgresos = 0, expectedCash, paymentCounts } = data
  const fmt = v => new Intl.NumberFormat('es-AR', { style: 'currency', currency: 'ARS' }).format(v || 0)
  const fmtDate = s => s ? new Date(s).toLocaleString('es-AR') : '—'
  const fmtTime = s => s ? new Date(s).toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit' }) : '—'
  const gananciaNet = totalSales + totalManualIngresos - totalManualEgresos - totalExpenses
  const cbDiff = cb.difference || 0

  return `<!DOCTYPE html>
<html lang="es">
<head>
<meta charset="UTF-8">
<title>Informe de Cierre #${cb.id}</title>
<style>
  *{box-sizing:border-box;margin:0;padding:0}
  body{font-family:Arial,sans-serif;font-size:12px;color:#1a1a1a;padding:24px}
  h1{font-size:20px;font-weight:bold;margin-bottom:2px}
  h2{font-size:12px;font-weight:bold;margin:18px 0 6px;padding-bottom:4px;border-bottom:2px solid #333;text-transform:uppercase;letter-spacing:.5px}
  .biz-info{color:#555;margin-bottom:16px}.biz-info p{margin:2px 0}
  table{width:100%;border-collapse:collapse;margin-bottom:8px;font-size:11px}
  th{background:#f0f0f0;text-align:left;padding:5px 8px;font-size:10px;text-transform:uppercase;letter-spacing:.3px;color:#555}
  td{padding:4px 8px;border-bottom:1px solid #eee}
  .r{text-align:right}.total-row td{font-weight:bold;background:#f9f9f9}
  .grn{color:#16a34a}.red{color:#dc2626}
  .sb{border:1px solid #ccc;border-radius:4px;padding:12px;margin-bottom:16px}
  .sr{display:flex;justify-content:space-between;padding:3px 0}
  .sr.bold{font-weight:bold;font-size:13px;border-top:1px solid #ccc;padding-top:6px;margin-top:4px}
  .badge{background:#fee2e2;color:#991b1b;padding:1px 5px;border-radius:3px;font-size:9px}
  .item-row td{color:#777;font-size:10px;background:#fafafa}
  .footer{margin-top:24px;padding-top:8px;border-top:1px solid #ddd;color:#999;font-size:10px;text-align:center}
  .print-btn{margin-top:16px;padding:8px 20px;background:#333;color:#fff;border:none;border-radius:4px;cursor:pointer;font-size:13px}
  @media print{.print-btn{display:none}@page{size:A4;margin:15mm}}
</style>
</head>
<body>
${biz.business_logo ? `<img src="${biz.business_logo}" style="height:50px;object-fit:contain;display:block;margin-bottom:8px" alt="logo">` : ''}
<h1>${biz.business_name || 'DELPA'}</h1>
<div class="biz-info">
  ${biz.business_address ? `<p>${biz.business_address}</p>` : ''}
  ${biz.business_phone ? `<p>Tel: ${biz.business_phone}</p>` : ''}
  ${biz.business_cuit ? `<p>CUIT: ${biz.business_cuit}</p>` : ''}
</div>

<h2>Informe de Cierre de Caja N° ${cb.id}</h2>
<div class="sb">
  <div class="sr"><span>Apertura:</span><span>${fmtDate(cb.opened_at)}</span></div>
  <div class="sr"><span>Cierre:</span><span>${fmtDate(cb.closed_at)}</span></div>
  <div class="sr"><span>Efectivo inicial:</span><span>${fmt(cb.opening_cash)}</span></div>
  ${cb.notes ? `<div class="sr"><span>Notas:</span><span>${cb.notes}</span></div>` : ''}
</div>

<h2>Resumen por medio de pago</h2>
<table>
  <thead><tr><th>Método</th><th class="r">Ventas</th><th class="r">Sistema</th><th class="r">Real contado</th><th class="r">Diferencia</th></tr></thead>
  <tbody>
    ${byMethod.map(m => {
      const real = paymentCounts[m.payment_method]?.real ?? m.total
      const d = real - m.total
      return `<tr>
        <td>${m.payment_method}</td><td class="r">${m.count}</td>
        <td class="r">${fmt(m.total)}</td><td class="r">${fmt(real)}</td>
        <td class="r ${d >= 0 ? 'grn' : 'red'}">${d >= 0 ? '+' : ''}${fmt(d)}</td>
      </tr>`
    }).join('')}
    <tr class="total-row">
      <td>TOTAL</td><td class="r">${allSales.length}</td>
      <td class="r">${fmt(totalSales)}</td><td class="r"></td><td class="r"></td>
    </tr>
  </tbody>
</table>

<h2>Ventas del período (${allSales.length})</h2>
<table>
  <thead><tr><th>N° Venta</th><th>Hora</th><th>Cliente</th><th>Vendedora</th><th>Método</th><th class="r">Total</th></tr></thead>
  <tbody>
    ${allSales.map(s => `<tr>
      <td>${s.sale_number || '#' + s.id}</td>
      <td>${fmtTime(s.created_at)}</td>
      <td>${s.client_name || '—'}</td>
      <td>${s.seller_name || '—'}</td>
      <td>${s.payment_method}${s.installments > 1 ? ` (${s.installments}c)` : ''}</td>
      <td class="r">${fmt(s.total)}</td>
    </tr>${(s.items || []).map(it => `<tr class="item-row">
      <td></td>
      <td colspan="4" style="padding-left:16px">↳ ${it.product_name} T.${it.size} ×${it.quantity} — ${fmt(it.unit_price)} c/u</td>
      <td class="r">${fmt(it.unit_price * it.quantity)}</td>
    </tr>`).join('')}`).join('')}
    <tr class="total-row"><td colspan="5">TOTAL VENTAS</td><td class="r">${fmt(totalSales)}</td></tr>
  </tbody>
</table>

${voidedSales.length > 0 ? `
<h2>Ventas anuladas (${voidedSales.length})</h2>
<table>
  <thead><tr><th>N° Venta</th><th class="r">Total</th><th>Motivo</th></tr></thead>
  <tbody>
    ${voidedSales.map(s => `<tr>
      <td>${s.sale_number || '#' + s.id} <span class="badge">ANULADA</span></td>
      <td class="r">${fmt(s.total)}</td>
      <td>${s.void_reason || '—'}</td>
    </tr>`).join('')}
  </tbody>
</table>` : ''}

${expenses.length > 0 ? `
<h2>Gastos del período (${expenses.length})</h2>
<table>
  <thead><tr><th>Concepto</th><th>Método</th><th class="r">Monto</th></tr></thead>
  <tbody>
    ${expenses.map(e => `<tr>
      <td>${e.concept}</td><td>${e.payment_method || 'Efectivo'}</td>
      <td class="r">${fmt(e.amount)}</td>
    </tr>`).join('')}
    <tr class="total-row"><td colspan="2">TOTAL GASTOS</td><td class="r">${fmt(totalExpenses)}</td></tr>
  </tbody>
</table>` : ''}

${manualMovements.length > 0 ? `
<h2>Movimientos manuales de caja (${manualMovements.length})</h2>
<table>
  <thead><tr><th>Tipo</th><th>Concepto</th><th>Método</th><th class="r">Monto</th></tr></thead>
  <tbody>
    ${manualMovements.map(m => `<tr>
      <td style="color:${m.type === 'ingreso' ? '#16a34a' : '#dc2626'}">${m.type}</td>
      <td>${m.concept || '—'}</td>
      <td>${m.payment_method || 'Efectivo'}</td>
      <td class="r ${m.type === 'ingreso' ? 'grn' : 'red'}">${m.type === 'egreso' ? '-' : '+'}${fmt(m.amount)}</td>
    </tr>`).join('')}
    ${totalManualIngresos > 0 ? `<tr class="total-row"><td colspan="3">TOTAL INGRESOS MANUALES</td><td class="r grn">+${fmt(totalManualIngresos)}</td></tr>` : ''}
    ${totalManualEgresos > 0 ? `<tr class="total-row"><td colspan="3">TOTAL EGRESOS MANUALES</td><td class="r red">-${fmt(totalManualEgresos)}</td></tr>` : ''}
  </tbody>
</table>` : ''}

<h2>Resumen final</h2>
<div class="sb">
  <div class="sr"><span>Total ventas:</span><span class="grn">${fmt(totalSales)}</span></div>
  ${totalManualIngresos > 0 ? `<div class="sr"><span>Ingresos manuales:</span><span class="grn">+${fmt(totalManualIngresos)}</span></div>` : ''}
  ${totalManualEgresos > 0 ? `<div class="sr red"><span>Egresos manuales:</span><span>-${fmt(totalManualEgresos)}</span></div>` : ''}
  <div class="sr red"><span>Total gastos:</span><span>-${fmt(totalExpenses)}</span></div>
  <div class="sr bold ${gananciaNet >= 0 ? 'grn' : 'red'}"><span>Ganancia neta:</span><span>${gananciaNet >= 0 ? '' : '-'}${fmt(Math.abs(gananciaNet))}</span></div>
  <div class="sr" style="margin-top:8px"><span>(−) Gastos en efectivo:</span><span class="red">-${fmt(cashExpenses)}</span></div>
  <div class="sr"><span>Efectivo esperado en caja:</span><span>${fmt(expectedCash)}</span></div>
  <div class="sr"><span>Efectivo real contado:</span><span>${fmt(cb.real_cash)}</span></div>
  <div class="sr bold ${cbDiff === 0 ? 'grn' : cbDiff > 0 ? 'grn' : 'red'}">
    <span>Diferencia:</span><span>${cbDiff >= 0 ? '+' : ''}${fmt(cbDiff)}</span>
  </div>
</div>

<button class="print-btn" onclick="window.print()">Imprimir</button>
<div class="footer">Generado por DELPA Gestión PRO · ${new Date().toLocaleString('es-AR')}</div>
</body>
</html>`
}
