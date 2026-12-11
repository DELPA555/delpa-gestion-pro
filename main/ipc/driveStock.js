// Stock en Google Drive (v3.4.0). Exporta el stock a una carpeta DELPA-Stock del Drive del
// cliente (separada de DELPA-Backup): un Stock-ACTUAL.xlsx que se sobrescribe siempre (mismo
// fileId) y una copia diaria Stock-YYYY-MM-DD.xlsx con retención de 30. Compartible en modo
// solo lectura. Reutiliza la sesión de Google de googledrive.js. Best-effort: nunca demora ni
// rompe una venta o un cierre; sin Drive conectado queda inactiva e informa.
const { ipcMain, BrowserWindow } = require('electron')
const { getDB } = require('../../database/db')
const { getDriveClient, isAuthError, handleAuthError } = require('./googledrive')
const XLSX = require('xlsx')
const { Readable } = require('stream')

const FOLDER_NAME = 'DELPA-Stock'
const ACTUAL_NAME = 'Stock-ACTUAL.xlsx'
const XLSX_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
const FOLDER_MIME = 'application/vnd.google-apps.folder'
const DAILY_KEEP = 30
const DEBOUNCE_MS = 60 * 1000

// ── Settings helpers ────────────────────────────────────────────────────────────
function getSetting(db, k) { try { return db.prepare('SELECT value FROM settings WHERE key=?').get(k)?.value || '' } catch { return '' } }
function setSetting(db, k, v) { try { db.prepare('INSERT OR REPLACE INTO settings (key,value) VALUES (?,?)').run(k, String(v)) } catch {} }
function isEnabled(db) { return getSetting(db, 'drive_stock_export_enabled') === '1' }
function includeCosts(db) { return getSetting(db, 'drive_stock_include_costs') === '1' }

// Fecha YYYY-MM-DD en horario de Argentina (el servidor/equipo puede estar en otra zona).
function arDateStr() {
  try { return new Date().toLocaleDateString('en-CA', { timeZone: 'America/Argentina/Buenos_Aires' }) }
  catch { return new Date().toISOString().slice(0, 10) }
}

// ── Generación del XLSX (SheetJS) ────────────────────────────────────────────────
// Devuelve un Buffer .xlsx. Sincrónico pero corre en el proceso MAIN (no congela el
// renderer); para miles de filas tarda muy poco (ver prueba de rendimiento).
function buildWorkbookBuffer(db, withCosts) {
  const rows = db.prepare(`
    SELECT p.barcode, p.name, p.category, p.color, p.price, p.cost, p.price_wholesale, ps.size, ps.stock
    FROM products p
    JOIN product_sizes ps ON ps.product_id = p.id
    WHERE p.active = 1
    ORDER BY p.name COLLATE NOCASE, ps.size
  `).all()
  const header = withCosts
    ? ['Código', 'Producto', 'Categoría', 'Color', 'Talle', 'Cantidad', 'Precio', 'Costo', 'Precio mayorista']
    : ['Código', 'Producto', 'Categoría', 'Color', 'Talle', 'Cantidad', 'Precio']
  const aoa = [header]
  for (const r of rows) {
    const base = [r.barcode || '', r.name || '', r.category || '', r.color || '', r.size || '', Number(r.stock) || 0, Number(r.price) || 0]
    if (withCosts) base.push(Number(r.cost) || 0, Number(r.price_wholesale) || 0)
    aoa.push(base)
  }
  const ws = XLSX.utils.aoa_to_sheet(aoa)
  ws['!cols'] = header.map((h, i) => ({ wch: i === 1 ? 32 : i === 2 ? 18 : 12 }))
  const wb = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(wb, ws, 'Stock')
  return XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' })
}

// ── Helpers de Drive ──────────────────────────────────────────────────────────
async function ensureFolder(drive) {
  const q = `name='${FOLDER_NAME}' and mimeType='${FOLDER_MIME}' and trashed=false`
  const r = await drive.files.list({ q, fields: 'files(id)', pageSize: 1 })
  if (r.data.files.length) return r.data.files[0].id
  const f = await drive.files.create({ requestBody: { name: FOLDER_NAME, mimeType: FOLDER_MIME }, fields: 'id' })
  return f.data.id
}

async function findInFolder(drive, folderId, name) {
  const q = `name='${name.replace(/'/g, "\\'")}' and '${folderId}' in parents and trashed=false`
  const r = await drive.files.list({ q, fields: 'files(id)', pageSize: 1 })
  return r.data.files.length ? r.data.files[0].id : null
}

// Sobrescribe (o crea si el cliente lo borró/movió) un xlsx por nombre dentro de la carpeta.
async function upsertXlsx(drive, folderId, name, buffer) {
  const existingId = await findInFolder(drive, folderId, name)
  if (existingId) {
    await drive.files.update({ fileId: existingId, media: { mimeType: XLSX_MIME, body: Readable.from(buffer) } })
    return existingId
  }
  const c = await drive.files.create({
    requestBody: { name, parents: [folderId], mimeType: XLSX_MIME },
    media: { mimeType: XLSX_MIME, body: Readable.from(buffer) },
    fields: 'id',
  })
  return c.data.id
}

// Borra las copias diarias más viejas, dejando las últimas DAILY_KEEP (por fecha del nombre).
async function pruneDaily(drive, folderId) {
  const r = await drive.files.list({
    q: `'${folderId}' in parents and trashed=false and name contains 'Stock-'`,
    fields: 'files(id,name)', pageSize: 200,
  })
  const daily = r.data.files
    .filter(f => /^Stock-\d{4}-\d{2}-\d{2}\.xlsx$/.test(f.name))
    .sort((a, b) => a.name.localeCompare(b.name)) // asc por fecha
  if (daily.length <= DAILY_KEEP) return
  const toDelete = daily.slice(0, daily.length - DAILY_KEEP)
  for (const f of toDelete) { try { await drive.files.delete({ fileId: f.id }) } catch {} }
}

// ── Export principal ──────────────────────────────────────────────────────────
let _running = false
async function exportNow(db, { manual = false } = {}) {
  if (!manual && !isEnabled(db)) return { ok: false, reason: 'disabled' }
  const drive = getDriveClient()
  if (!drive) return { ok: false, reason: 'not_connected' }
  if (_running) return { ok: false, reason: 'busy' }
  _running = true
  try {
    const buffer = buildWorkbookBuffer(db, includeCosts(db))
    const folderId = await ensureFolder(drive)
    await upsertXlsx(drive, folderId, ACTUAL_NAME, buffer)
    await upsertXlsx(drive, folderId, `Stock-${arDateStr()}.xlsx`, buffer)
    await pruneDaily(drive, folderId)
    const at = new Date().toISOString()
    setSetting(db, 'drive_stock_last_export', at)
    setSetting(db, 'drive_stock_folder_id', folderId)
    return { ok: true, lastExport: at }
  } catch (e) {
    if (isAuthError(e)) { try { handleAuthError(e, 'DRIVE-STOCK') } catch {}; return { ok: false, reason: 'session_expired' } }
    return { ok: false, reason: 'error', error: String((e && e.message) || e).slice(0, 180) }
  } finally {
    _running = false
  }
}

// Debounce de 60s tras cambios de stock. Best-effort, no bloquea. No-op si está apagado
// o sin Drive conectado.
let _timer = null
function scheduleDriveStockExport(db) {
  try {
    if (!isEnabled(db)) return
    if (_timer) clearTimeout(_timer)
    _timer = setTimeout(() => { _timer = null; try { exportNow(db).catch(() => {}) } catch {} }, DEBOUNCE_MS)
    if (_timer && _timer.unref) _timer.unref()
  } catch {}
}

// ── Compartir carpeta (solo lectura) ────────────────────────────────────────────
async function folderLink(drive, folderId) {
  try { const g = await drive.files.get({ fileId: folderId, fields: 'webViewLink' }); return g.data.webViewLink || '' } catch { return '' }
}

async function shareFolder(db, { mode, emails }) {
  const drive = getDriveClient()
  if (!drive) return { ok: false, reason: 'not_connected' }
  try {
    const folderId = await ensureFolder(drive)
    setSetting(db, 'drive_stock_folder_id', folderId)
    if (mode === 'anyone') {
      await drive.permissions.create({ fileId: folderId, requestBody: { type: 'anyone', role: 'reader' } })
    } else {
      const list = (Array.isArray(emails) ? emails : []).map(e => String(e || '').trim()).filter(Boolean).slice(0, 5)
      if (!list.length) return { ok: false, reason: 'no_emails' }
      for (const emailAddress of list) {
        await drive.permissions.create({ fileId: folderId, requestBody: { type: 'user', role: 'reader', emailAddress }, sendNotificationEmail: false })
      }
    }
    const link = await folderLink(drive, folderId)
    return { ok: true, link }
  } catch (e) {
    if (isAuthError(e)) { try { handleAuthError(e, 'DRIVE-STOCK-SHARE') } catch {}; return { ok: false, reason: 'session_expired' } }
    return { ok: false, reason: 'error', error: String((e && e.message) || e).slice(0, 180) }
  }
}

async function unshareFolder(db) {
  const drive = getDriveClient()
  if (!drive) return { ok: false, reason: 'not_connected' }
  try {
    const folderId = getSetting(db, 'drive_stock_folder_id') || await ensureFolder(drive)
    const perms = await drive.permissions.list({ fileId: folderId, fields: 'permissions(id,role,type)' })
    for (const p of (perms.data.permissions || [])) {
      if (p.role === 'owner') continue
      try { await drive.permissions.delete({ fileId: folderId, permissionId: p.id }) } catch {}
    }
    return { ok: true }
  } catch (e) {
    if (isAuthError(e)) { try { handleAuthError(e, 'DRIVE-STOCK-UNSHARE') } catch {}; return { ok: false, reason: 'session_expired' } }
    return { ok: false, reason: 'error', error: String((e && e.message) || e).slice(0, 180) }
  }
}

async function getInfo(db) {
  const base = {
    enabled: isEnabled(db),
    includeCosts: includeCosts(db),
    lastExport: getSetting(db, 'drive_stock_last_export') || null,
    connected: false, shared: false, mode: null, link: '', emails: [],
  }
  const drive = getDriveClient()
  if (!drive) return base
  base.connected = true
  try {
    const q = `name='${FOLDER_NAME}' and mimeType='${FOLDER_MIME}' and trashed=false`
    const r = await drive.files.list({ q, fields: 'files(id)', pageSize: 1 })
    if (!r.data.files.length) return base
    const folderId = r.data.files[0].id
    setSetting(db, 'drive_stock_folder_id', folderId)
    const perms = await drive.permissions.list({ fileId: folderId, fields: 'permissions(id,role,type,emailAddress)' })
    const shared = (perms.data.permissions || []).filter(p => p.role !== 'owner')
    if (shared.length) {
      base.shared = true
      base.mode = shared.some(p => p.type === 'anyone') ? 'anyone' : 'users'
      base.emails = shared.filter(p => p.type === 'user' && p.emailAddress).map(p => p.emailAddress)
      base.link = await folderLink(drive, folderId)
    }
  } catch {}
  return base
}

// ── IPC ─────────────────────────────────────────────────────────────────────────
ipcMain.handle('drivestock:exportNow', async () => exportNow(getDB(), { manual: true }))
ipcMain.handle('drivestock:info', async () => getInfo(getDB()))
ipcMain.handle('drivestock:share', async (_e, payload = {}) => shareFolder(getDB(), { mode: payload.mode === 'anyone' ? 'anyone' : 'users', emails: payload.emails || [] }))
ipcMain.handle('drivestock:unshare', async () => unshareFolder(getDB()))

module.exports = { exportNow, scheduleDriveStockExport }
