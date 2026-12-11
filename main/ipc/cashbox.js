const { ipcMain } = require('electron')
const { getDB } = require('../../database/db')

// Fondo de caja (cambio inicial) habilitado en Configuración (setting fondo_caja_enabled).
function fondoCajaEnabled(db) {
  try { return db.prepare("SELECT value FROM settings WHERE key='fondo_caja_enabled'").get()?.value === '1' } catch { return false }
}

// Returns sales totals grouped by payment method, handling both single-payment (old)
// and multi-payment (sale_payments table) sales transparently.
function getSalesByMethod(db, cashboxId) {
  const fromPayments = db.prepare(`
    SELECT sp.payment_method, SUM(sp.final_amount) as total, COUNT(*) as count
    FROM sale_payments sp JOIN sales s ON s.id=sp.sale_id
    WHERE s.cashbox_id=? AND s.voided=0
    GROUP BY sp.payment_method
  `).all(cashboxId)
  const fromSales = db.prepare(`
    SELECT s.payment_method, SUM(s.total) as total, COUNT(*) as count
    FROM sales s LEFT JOIN sale_payments sp ON sp.sale_id=s.id
    WHERE s.cashbox_id=? AND s.voided=0 AND sp.id IS NULL
    GROUP BY s.payment_method
  `).all(cashboxId)
  const merged = {}
  for (const row of [...fromPayments, ...fromSales]) {
    if (!merged[row.payment_method]) merged[row.payment_method] = { payment_method: row.payment_method, total: 0, count: 0 }
    merged[row.payment_method].total += row.total
    merged[row.payment_method].count += row.count
  }
  return Object.values(merged).sort((a, b) => b.total - a.total)
}

// Agrupa el array de getSalesByMethod en 3 baldes: efectivo / tarjeta / otros.
// Mismo criterio que computeMediosPago de centralPortalPing (split-aware ya viene en byMethod).
function bucketMedios(byMethod) {
  let efectivo = 0, tarjeta = 0, otros = 0
  for (const m of (byMethod || [])) {
    const pm = String(m.payment_method || '').toLowerCase()
    const amt = Number(m.total) || 0
    if (/efectivo/.test(pm)) efectivo += amt
    else if (/tarjeta|d[eé]bito|cr[eé]dito|visa|master|posnet/.test(pm)) tarjeta += amt
    else otros += amt
  }
  return { efectivo, tarjeta, otros }
}

function getCashSales(db, cashboxId) {
  const fromPayments = db.prepare(`
    SELECT COALESCE(SUM(sp.final_amount),0) as total
    FROM sale_payments sp JOIN sales s ON s.id=sp.sale_id
    WHERE s.cashbox_id=? AND s.voided=0 AND sp.payment_method='Efectivo'
  `).get(cashboxId)
  const fromSales = db.prepare(`
    SELECT COALESCE(SUM(s.total),0) as total
    FROM sales s LEFT JOIN sale_payments sp ON sp.sale_id=s.id
    WHERE s.cashbox_id=? AND s.voided=0 AND s.payment_method='Efectivo' AND sp.id IS NULL
  `).get(cashboxId)
  return fromPayments.total + fromSales.total
}

// Solo los gastos pagados EN EFECTIVO afectan el efectivo esperado de la caja.
// Los gastos por transferencia/tarjeta/etc. no salen del cajón.
// Incluye además los gastos en efectivo del MISMO DÍA que quedaron SIN caja asignada
// (caso típico: se paga el alquiler antes de abrir la caja → cashbox_id NULL).
function getCashExpenses(db, cashbox) {
  if (!cashbox) return 0
  return db.prepare(`
    SELECT COALESCE(SUM(amount),0) as total FROM expenses
    WHERE payment_method='Efectivo'
      AND ( cashbox_id=?
            OR (cashbox_id IS NULL AND date(created_at,'localtime') = date(?, 'localtime')) )
  `).get(cashbox.id, cashbox.opened_at).total
}

// Asigna a la caja los gastos del mismo día que quedaron sin caja (huérfanos),
// para que queden registrados en su cierre y no se pierdan del cálculo.
function adoptOrphanExpenses(db, cashbox) {
  return db.prepare(`
    UPDATE expenses SET cashbox_id=?
    WHERE cashbox_id IS NULL
      AND date(created_at,'localtime') = date(?, 'localtime')
  `).run(cashbox.id, cashbox.opened_at).changes
}

ipcMain.handle('cashbox:movements', (_, cashboxId) => {
  const db = getDB()
  const sales = db.prepare(`
    SELECT s.id as sale_id, s.total as amount, s.payment_method, s.created_at,
           s.seller_name, c.name as client_name, 'venta' as concept, 'ingreso' as type
    FROM sales s LEFT JOIN clients c ON c.id=s.client_id
    WHERE s.cashbox_id=? AND s.voided=0
  `).all(cashboxId)
  const manual = db.prepare(`
    SELECT id, null as sale_id, amount, payment_method, created_at, null as seller_name,
           null as client_name, concept, type
    FROM cashbox_movements WHERE cashbox_id=?
  `).all(cashboxId)
  const expenses = db.prepare(`
    SELECT id, null as sale_id, amount, payment_method, created_at, null as seller_name,
           null as client_name, concept, 'egreso' as type
    FROM expenses WHERE cashbox_id=?
  `).all(cashboxId)
  const all = [...sales, ...manual, ...expenses]
  all.sort((a, b) => new Date(b.created_at) - new Date(a.created_at))
  return all
})

ipcMain.handle('cashbox:addMovement', (_, { cashboxId, type, concept, amount, paymentMethod }) => {
  if (!cashboxId) throw new Error('Caja no especificada')
  if (!concept || !String(concept).trim()) throw new Error('El concepto es obligatorio')
  if (!amount || Number(amount) <= 0) throw new Error('El monto debe ser mayor a cero')
  const db = getDB()
  const { lastInsertRowid } = db.prepare(
    'INSERT INTO cashbox_movements (cashbox_id,type,concept,amount,payment_method) VALUES (?,?,?,?,?)'
  ).run(cashboxId, type, concept, Number(amount), paymentMethod || 'Efectivo')
  return lastInsertRowid
})

ipcMain.handle('cashbox:current', () =>
  getDB().prepare("SELECT * FROM cashbox WHERE status='open' ORDER BY id DESC LIMIT 1").get() || null
)

ipcMain.handle('cashbox:currentAll', () =>
  getDB().prepare("SELECT * FROM cashbox WHERE status='open' ORDER BY opened_at ASC").all()
)

ipcMain.handle('cashbox:todaySummary', () => {
  const db = getDB()
  const openCbs = db.prepare("SELECT * FROM cashbox WHERE status='open' ORDER BY opened_at ASC").all()
  if (openCbs.length === 0) return null
  let totalOpening = 0, totalSales = 0, totalExpenses = 0, expectedCash = 0
  for (const cb of openCbs) {
    totalOpening += (cb.opening_cash || 0)
    const byMethod = getSalesByMethod(db, cb.id)
    const cashSales = getCashSales(db, cb.id)
    // Total de gastos del día (todos los medios, incl. huérfanos del día) para mostrar
    const exp = db.prepare(`
      SELECT COALESCE(SUM(amount),0) as total FROM expenses
      WHERE cashbox_id=? OR (cashbox_id IS NULL AND date(created_at,'localtime') = date(?, 'localtime'))
    `).get(cb.id, cb.opened_at).total
    // Solo los gastos EN EFECTIVO restan del efectivo esperado
    const cashExp = getCashExpenses(db, cb)
    const cashManIn  = db.prepare("SELECT COALESCE(SUM(amount),0) as total FROM cashbox_movements WHERE cashbox_id=? AND type='ingreso' AND payment_method='Efectivo'").get(cb.id).total
    const cashManOut = db.prepare("SELECT COALESCE(SUM(amount),0) as total FROM cashbox_movements WHERE cashbox_id=? AND type='egreso' AND payment_method='Efectivo'").get(cb.id).total
    totalSales    += byMethod.reduce((s, m) => s + m.total, 0)
    totalExpenses += exp
    expectedCash  += (cb.opening_cash || 0) + cashSales + cashManIn - cashManOut - cashExp
  }
  return {
    openCount: openCbs.length,
    shifts: openCbs.map(c => c.shift || `#${c.id}`),
    totalOpening,
    totalSales,
    totalExpenses,
    expectedCash,
  }
})

ipcMain.handle('cashbox:open', (_, { openingCash, notes, shift, cambioInicial }) => {
  const db = getDB()
  const shiftVal = shift || ''
  // Allow multiple cashboxes open simultaneously, but not the same shift twice
  if (db.prepare("SELECT id FROM cashbox WHERE status='open' AND shift=?").get(shiftVal))
    throw new Error(shiftVal ? `El turno "${shiftVal}" ya tiene una caja abierta` : 'Ya hay una caja sin turno abierta')
  // Cambio inicial (fondo de caja del día anterior): solo se guarda si la función está activa.
  const cambio = fondoCajaEnabled(db) ? (Number(cambioInicial) || 0) : 0
  const { lastInsertRowid: id } = db.prepare('INSERT INTO cashbox (opening_cash,notes,shift,cambioInicial) VALUES (?,?,?,?)').run(openingCash || 0, notes || '', shiftVal, cambio)
  const shiftInfo = shiftVal ? ` (turno: ${shiftVal})` : ''
  db.prepare(`INSERT INTO audit_log (action,module,entity_id,description) VALUES ('OPEN','cashbox',?,?)`).run(id, `Caja abierta con $${openingCash || 0}${shiftInfo}`)
  try { require('./techLogs').logTech('info', 'caja', `Apertura de caja #${id}${shiftInfo} — fondo $${openingCash || 0}`) } catch {}
  // Portal web (v3.3.11): abrir caja cambia el estado → refrescar el portal YA (sin debounce).
  try { require('../lib/centralPortalPing').portalSyncNow(db) } catch {}
  return id
})

ipcMain.handle('cashbox:summary', async (_, cashboxId) => {
  const db = getDB()
  const cashbox = db.prepare('SELECT * FROM cashbox WHERE id=?').get(cashboxId)
  const byMethod = getSalesByMethod(db, cashboxId)
  const expenses = db.prepare(`
    SELECT COALESCE(SUM(amount),0) as total, COUNT(*) as count FROM expenses
    WHERE cashbox_id=? OR (cashbox_id IS NULL AND date(created_at,'localtime') = date(?, 'localtime'))
  `).get(cashboxId, cashbox?.opened_at)
  const cashExpenses = getCashExpenses(db, cashbox)
  const totalSales = byMethod.reduce((s, m) => s + m.total, 0)
  const cashSales = getCashSales(db, cashboxId)
  const manualIn  = db.prepare("SELECT COALESCE(SUM(amount),0) as total FROM cashbox_movements WHERE cashbox_id=? AND type='ingreso'").get(cashboxId).total
  const manualOut = db.prepare("SELECT COALESCE(SUM(amount),0) as total FROM cashbox_movements WHERE cashbox_id=? AND type='egreso'").get(cashboxId).total
  const cashManualIn  = db.prepare("SELECT COALESCE(SUM(amount),0) as total FROM cashbox_movements WHERE cashbox_id=? AND type='ingreso' AND payment_method='Efectivo'").get(cashboxId).total
  const cashManualOut = db.prepare("SELECT COALESCE(SUM(amount),0) as total FROM cashbox_movements WHERE cashbox_id=? AND type='egreso' AND payment_method='Efectivo'").get(cashboxId).total
  // Ventas de Tienda Nube del día (no afectan el efectivo; solo el resumen del día)
  let tnSales = null
  try {
    const { getTnSalesForPeriod } = require('./tiendanube')
    const tn = await getTnSalesForPeriod('day')
    if (tn && tn.connected && !tn.error) tnSales = { total: tn.total || 0, count: tn.count || 0 }
  } catch { /* TN no conectada */ }
  return {
    cashbox,
    byMethod,
    expenses,
    cashExpenses,
    manualIngresos: manualIn,
    manualEgresos:  manualOut,
    totalSales,
    tnSales,
    // Efectivo esperado = apertura + ventas efectivo + ingresos manuales efectivo
    //                     - gastos EN EFECTIVO - egresos manuales efectivo
    expectedCash: (cashbox?.opening_cash || 0) + cashSales + cashManualIn - cashManualOut - cashExpenses,
    // Fondo de caja (cambio inicial): para el desglose del cierre si la función está activa.
    fondoCajaEnabled: fondoCajaEnabled(db),
    cambioInicial: fondoCajaEnabled(db) ? (Number(cashbox?.cambioInicial) || 0) : 0,
  }
})

ipcMain.handle('cashbox:close', async (_, { cashboxId, realCash, notes, paymentCounts }) => {
  const db = getDB()
  const cashbox = db.prepare('SELECT * FROM cashbox WHERE id=?').get(cashboxId)
  if (!cashbox) throw new Error('Caja no encontrada')
  // Adoptar los gastos del día que quedaron sin caja (ej: alquiler pagado antes de abrir)
  try { adoptOrphanExpenses(db, cashbox) } catch (e) { console.error('[cashbox:close] adoptar gastos huérfanos:', e.message) }
  const cashTotal = getCashSales(db, cashboxId)
  const cashExpenses = getCashExpenses(db, cashbox)
  const cashManualIn  = db.prepare("SELECT COALESCE(SUM(amount),0) as total FROM cashbox_movements WHERE cashbox_id=? AND type='ingreso' AND payment_method='Efectivo'").get(cashboxId).total
  const cashManualOut = db.prepare("SELECT COALESCE(SUM(amount),0) as total FROM cashbox_movements WHERE cashbox_id=? AND type='egreso' AND payment_method='Efectivo'").get(cashboxId).total
  // Solo restar los gastos pagados en efectivo (los de otros medios no salen del cajón)
  const expected = cashbox.opening_cash + cashTotal + cashManualIn - cashManualOut - cashExpenses
  // Fondo de caja (cambio inicial): si está activo, se descuenta del efectivo declarado
  // para calcular la diferencia REAL de ventas (no es venta, es capital para dar vuelto).
  const cambio = fondoCajaEnabled(db) ? (Number(cashbox.cambioInicial) || 0) : 0
  // Sin recuento: se asume que el cajón tiene el esperado + el cambio → diferencia 0.
  const effectiveRealCash = realCash != null ? Number(realCash) : (expected + cambio)
  const diff = effectiveRealCash - cambio - expected
  const countsJson = paymentCounts ? JSON.stringify(paymentCounts) : '{}'
  db.prepare("UPDATE cashbox SET real_cash=?,closing_cash=?,difference=?,status='closed',closed_at=CURRENT_TIMESTAMP,notes=?,payment_counts_json=? WHERE id=?")
    .run(effectiveRealCash, expected, diff, notes || '', countsJson, cashboxId)
  db.prepare(`INSERT INTO audit_log (action,module,entity_id,description) VALUES ('CLOSE','cashbox',?,?)`).run(cashboxId, `Caja cerrada. Efectivo real: $${effectiveRealCash}, Diferencia: $${diff.toFixed(2)}`)

  // Transferencia AUTOMÁTICA del efectivo contado a la Caja Grande
  let transfer = null
  try {
    if (effectiveRealCash > 0) {
      let createdBy = ''
      try { createdBy = require('./auth').getCurrentSession()?.username || '' } catch {}
      const { transferCashboxClose } = require('./maincashbox')
      const r = transferCashboxClose(db, { cashboxId, amount: effectiveRealCash, shift: cashbox.shift, createdBy })
      transfer = { amount: effectiveRealCash, mainBalance: r.balanceAfter }
    }
  } catch (e) { console.error('[cashbox:close] transferencia automática a caja grande:', e.message) }
  try { require('./techLogs').logTech(Math.abs(diff) > 0.5 ? 'warn' : 'info', 'caja', `Cierre de caja #${cashboxId} — esperado $${expected.toFixed(2)}, contado $${effectiveRealCash.toFixed(2)}, dif $${diff.toFixed(2)}`) } catch {}

  // Datos consolidados del cierre (ventas por medio, cantidad, totales) para el historial y el email.
  const byMethod = getSalesByMethod(db, cashboxId)
  const medios = bucketMedios(byMethod)
  const totalVentas = byMethod.reduce((s, m) => s + (Number(m.total) || 0), 0)
  const cantidadVentas = db.prepare('SELECT COUNT(*) as n FROM sales WHERE cashbox_id=? AND voided=0').get(cashboxId).n
  const efectivoNeto = effectiveRealCash - cambio // efectivo contado sin el fondo de cambio
  const fechaCierre = new Date().toISOString()

  // Historial de cierres (v3.3.4): registro denormalizado persistente para la página de historial.
  try {
    db.prepare(`INSERT INTO cashbox_history
      (cashboxId, fechaApertura, fechaCierre, turno, cambioInicial, efectivoDeclarado, efectivoEsperado,
       efectivoNeto, diferencia, totalVentas, cantidadVentas, efectivo, tarjeta, otros, gastos, transferido)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`)
      .run(cashboxId, cashbox.opened_at || '', fechaCierre, cashbox.shift || '', cambio, effectiveRealCash, expected,
        efectivoNeto, diff, totalVentas, cantidadVentas, medios.efectivo, medios.tarjeta, medios.otros,
        cashExpenses, (transfer?.amount || 0))
  } catch (e) { try { require('./techLogs').logTech('error', 'caja', 'Fallo guardando historial de cierre: ' + e.message, e.stack) } catch {} }

  // Informe A4 del cierre como PDF (base64) para adjuntarlo al email (v3.3.8). Best-effort:
  // si falla la generación, el email igual sale (sin adjunto). Se genera con el mismo HTML
  // que el botón "Imprimir informe A4" vía Electron printToPDF (no puppeteer).
  let pdfBase64 = ''
  try { pdfBase64 = await require('./email').generateCashboxReportPdfBase64(cashboxId) } catch (e) {
    try { require('./techLogs').logTech('warn', 'email', 'No se pudo generar el PDF del cierre: ' + e.message) } catch {}
  }
  // El /evento del VPS acepta hasta ~6mb; si el PDF quedó enorme (día con muchísimas ventas),
  // lo omitimos para que el email igual salga (sin adjunto) en vez de que el POST sea rechazado.
  if (pdfBase64 && pdfBase64.length > 4500000) {
    try { require('./techLogs').logTech('warn', 'email', 'PDF del cierre demasiado grande (' + pdfBase64.length + ' bytes), se envía el email sin adjunto') } catch {}
    pdfBase64 = ''
  }

  // Email de cierre de caja (v3.3.4): se enruta por el servidor central (VPS vía Resend),
  // igual que las alertas. Antes salía por la config local de Resend del cliente — que
  // nunca se cargaba — y los cierres fallaban en silencio. Fire-and-forget (no bloquea).
  try {
    // v3.3.13: el cierre va a la UNIÓN de portal_alert_email + email_to + alert_email, no
    // solo a portal_alert_email. `recipients` (array) es el campo nuevo que el servidor suma
    // a los suyos; `alertEmail` se manda igual con la unión unida por coma para que un
    // servidor viejo (que solo lee alertEmail y separa por ,/;) ya alcance a todos.
    const recipients = require('./email').getNotifyRecipients(db)
    const alertEmail = recipients.join(', ')
    require('../lib/centralPortalPing').sendEvento(db, 'cierre_caja_email', {
      fecha: fechaCierre,
      turno: cashbox.shift || '',
      efectivoDeclarado: effectiveRealCash,
      cambioInicial: cambio,
      efectivoNeto,
      efectivoEsperado: expected,
      diferencia: diff,
      mediosPago: medios,
      totalVentas,
      cantidadVentas,
      gastos: cashExpenses,
      transferido: (transfer?.amount || 0),
      gananciaNeta: totalVentas - cashExpenses,
      pdfBase64,
      alertEmail,
      recipients,
    })
  } catch (e) { try { require('./techLogs').logTech('error', 'email', 'Fallo envío email de cierre de caja: ' + e.message, e.stack) } catch {} }

  // Portal web (v3.3.11): el cierre cambia caja/stock → refrescar el portal YA (sin debounce).
  try { require('../lib/centralPortalPing').portalSyncNow(db) } catch {}
  // Stock en Drive (v3.4.0): el cierre dispara la exportación (best-effort, con debounce).
  try { require('./driveStock').scheduleDriveStockExport(db) } catch {}

  // Informe de stock por email al cerrar la caja (v3.3.12), OPCIONAL: se activa con el
  // interruptor "Enviar stock por email al cerrar caja" (setting stock_report_on_close,
  // apagado por defecto). Reutiliza el generador de stockReport.js + sendEmail (Resend) y
  // va a la unión de destinatarios (getNotifyRecipients). Best-effort y asíncrono: nunca demora ni rompe el cierre.
  try {
    const on = (db.prepare("SELECT value FROM settings WHERE key='stock_report_on_close'").get()?.value || '') === '1'
    if (on) {
      const { getNotifyRecipients } = require('./email')
      const to = getNotifyRecipients(db) // v3.3.13: unión portal_alert_email + email_to + alert_email
      if (to.length) {
        const { buildReport, htmlToPDF } = require('./stockReport')
        const f = { categories: [], supplierIds: [], productIds: [], onlyWithStock: true, showPrice: true, showCost: true, showValue: true, sortBy: 'name' }
        const { html, biz } = buildReport(db, f)
        const bizName = (biz && biz.business_name) || 'DELPA'
        const dateStr = new Date().toLocaleDateString('es-AR')
        ;(async () => {
          let pdf = null
          try { pdf = await htmlToPDF(html) } catch {}
          const opts = {
            to, fromName: bizName,
            subject: `Stock al cierre de caja — ${bizName} — ${dateStr}`,
            html: `<div style="font-family:sans-serif;max-width:560px;color:#333"><h2 style="margin-bottom:6px">${bizName}</h2><p style="color:#555;font-size:14px">Informe de stock al cierre de caja del ${dateStr}.</p><p style="color:#999;font-size:12px;margin-top:16px">Se adjunta el detalle en PDF. Enviado desde DELPA Gestión PRO.</p></div>`,
          }
          if (pdf) opts.attachments = [{ filename: `Stock-${new Date().toISOString().slice(0, 10)}.pdf`, content: pdf, contentType: 'application/pdf' }]
          try { await require('../lib/mailer').sendEmail(opts) }
          catch (e) { try { require('./techLogs').logTech('warn', 'email', 'Informe de stock al cierre no enviado: ' + String((e && e.message) || e).slice(0, 120)) } catch {} }
        })()
      }
    }
  } catch {}

  return { expectedCash: expected, difference: diff, transfer }
})

ipcMain.handle('cashbox:report', async (_, cashboxId) => {
  const db = getDB()
  const cashbox = db.prepare('SELECT * FROM cashbox WHERE id=?').get(cashboxId)
  if (!cashbox) return null
  const byMethod = getSalesByMethod(db, cashboxId)
  const voidedSales = db.prepare(`
    SELECT s.id, s.sale_number, s.total, s.created_at, s.void_reason, c.name as client_name
    FROM sales s LEFT JOIN clients c ON c.id=s.client_id
    WHERE s.cashbox_id=? AND s.voided=1
  `).all(cashboxId)
  const allSales = db.prepare(`
    SELECT s.id, s.sale_number, s.total, s.created_at, s.payment_method, s.installments,
           c.name as client_name, s.seller_name
    FROM sales s LEFT JOIN clients c ON c.id=s.client_id
    WHERE s.cashbox_id=? AND s.voided=0 ORDER BY s.created_at ASC
  `).all(cashboxId)
  const getItems = db.prepare('SELECT product_name, size, quantity, unit_price FROM sale_items WHERE sale_id=?')
  const getPayments = db.prepare('SELECT payment_method, final_amount, installments FROM sale_payments WHERE sale_id=? ORDER BY id ASC')
  for (const sale of allSales) {
    sale.items = getItems.all(sale.id)
    sale.payments = getPayments.all(sale.id)
  }
  const expenses = db.prepare(`
    SELECT * FROM expenses
    WHERE cashbox_id=? OR (cashbox_id IS NULL AND date(created_at,'localtime') = date(?, 'localtime'))
    ORDER BY created_at ASC
  `).all(cashboxId, cashbox.opened_at)
  const manualMovements = db.prepare('SELECT * FROM cashbox_movements WHERE cashbox_id=? ORDER BY created_at ASC').all(cashboxId)
  const totalSales = byMethod.reduce((s, m) => s + m.total, 0)
  const totalExpenses = expenses.reduce((s, e) => s + e.amount, 0)
  const cashExpenses = expenses.filter(e => (e.payment_method || 'Efectivo') === 'Efectivo').reduce((s, e) => s + e.amount, 0)
  const totalManualIngresos = manualMovements.filter(m => m.type === 'ingreso').reduce((s, m) => s + m.amount, 0)
  const totalManualEgresos  = manualMovements.filter(m => m.type === 'egreso').reduce((s, m) => s + m.amount, 0)
  const cashSales = getCashSales(db, cashboxId)
  const cashManualIn  = manualMovements.filter(m => m.type === 'ingreso' && m.payment_method === 'Efectivo').reduce((s, m) => s + m.amount, 0)
  const cashManualOut = manualMovements.filter(m => m.type === 'egreso'  && m.payment_method === 'Efectivo').reduce((s, m) => s + m.amount, 0)
  // Solo restar los gastos pagados en efectivo
  const expectedCash = cashbox.opening_cash + cashSales + cashManualIn - cashManualOut - cashExpenses
  let paymentCounts = {}
  try { paymentCounts = JSON.parse(cashbox.payment_counts_json || '{}') } catch {}
  // Ventas de Tienda Nube del día (no afectan el efectivo; solo el resumen del día)
  let tnSales = null
  try {
    const { getTnSalesForPeriod } = require('./tiendanube')
    const tn = await getTnSalesForPeriod('day')
    if (tn && tn.connected && !tn.error) tnSales = { total: tn.total || 0, count: tn.count || 0 }
  } catch { /* TN no conectada */ }
  return { cashbox, byMethod, allSales, voidedSales, expenses, manualMovements, totalSales, totalExpenses, cashExpenses, totalManualIngresos, totalManualEgresos, expectedCash, paymentCounts, tnSales }
})

ipcMain.handle('cashbox:history', (_, { page = 1, limit = 20 } = {}) => {
  const db = getDB()
  const offset = (page - 1) * limit
  const { count } = db.prepare('SELECT COUNT(*) as count FROM cashbox').get()
  const rows = db.prepare('SELECT * FROM cashbox ORDER BY opened_at DESC LIMIT ? OFFSET ?').all(limit, offset)
  return { cashboxes: rows, total: count, pages: Math.ceil(count / limit) }
})

// Historial de cierres denormalizado (v3.3.4): últimos 200 registros, más reciente primero.
ipcMain.handle('cashbox:closesHistory', () => {
  const db = getDB()
  try { return db.prepare('SELECT * FROM cashbox_history ORDER BY fechaCierre DESC LIMIT 200').all() }
  catch { return [] }
})
