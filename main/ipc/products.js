const { ipcMain, dialog } = require('electron')
const fs   = require('fs')
const { getDB } = require('../../database/db')
const { setCtx, resetCtx } = require('../lib/stockMovements')

function genEAN13(id) {
  const base = '779' + String(id).padStart(9, '0')
  let sum = 0
  for (let i = 0; i < 12; i++) sum += Number(base[i]) * (i % 2 === 0 ? 1 : 3)
  return base + (10 - sum % 10) % 10
}

function sizeToCode(size) {
  const ALPHA = { XS: 80, S: 81, M: 82, L: 83, XL: 84, XXL: 85, XXXL: 86, '4XL': 87, '5XL': 88, Único: 89, UNICO: 89, unico: 89 }
  const s = String(size).trim()
  if (ALPHA[s] !== undefined) return ALPHA[s]
  const num = parseInt(s, 10)
  if (!isNaN(num) && num >= 0 && num <= 79) return num
  let h = 0
  for (const c of s) h = (h * 31 + c.charCodeAt(0)) & 0xff
  return 90 + (h % 10)
}

function genSizeBarcode(productId, size) {
  const sizeCode = sizeToCode(size)
  const pid = Math.abs(Number(productId)) % 10000000
  const base = '779' + String(pid).padStart(7, '0') + String(sizeCode).padStart(2, '0')
  let sum = 0
  for (let i = 0; i < 12; i++) sum += Number(base[i]) * (i % 2 === 0 ? 1 : 3)
  return base + String((10 - sum % 10) % 10)
}

function generateSizeBarcodes(db, productId) {
  try {
    const sizes = db.prepare("SELECT id, size FROM product_sizes WHERE product_id=? AND (size_barcode IS NULL OR size_barcode='')").all(productId)
    const upd = db.prepare('UPDATE product_sizes SET size_barcode=? WHERE id=?')
    for (const sz of sizes) upd.run(genSizeBarcode(productId, sz.size), sz.id)
  } catch (e) {
    console.error('[generateSizeBarcodes] products:', e.message)
  }
}

const SIZE_ORDER = `CASE size
  WHEN '34' THEN 1 WHEN '36' THEN 2 WHEN '38' THEN 3 WHEN '40' THEN 4 WHEN '42' THEN 5
  WHEN '44' THEN 6 WHEN '46' THEN 7 WHEN '48' THEN 8 WHEN '50' THEN 9
  WHEN 'XS' THEN 10 WHEN 'S' THEN 11 WHEN 'M' THEN 12 WHEN 'L' THEN 13 WHEN 'XL' THEN 14 WHEN 'XXL' THEN 15 WHEN 'XXXL' THEN 16
  ELSE 99 END`

// ─── List (main products only, with variants nested) ──────────────────────────

ipcMain.handle('products:list', (_, { page = 1, search = '', category = '', brand = '', limit = 25 } = {}) => {
  const db = getDB()
  const offset = (page - 1) * limit
  let where = 'WHERE p.active=1 AND (p.parent_product_id IS NULL OR p.is_variant=0)'
  const params = []
  if (search) {
    where += ' AND (p.name LIKE ? OR p.barcode LIKE ? OR p.external_barcode LIKE ? OR p.brand LIKE ?)'
    params.push(`%${search}%`, `%${search}%`, `%${search}%`, `%${search}%`)
  }
  if (category) { where += ' AND p.category=?'; params.push(category) }
  if (brand)    { where += ' AND p.brand=?';    params.push(brand) }

  const { count } = db.prepare(`SELECT COUNT(*) as count FROM products p ${where}`).get(...params)
  const rows = db.prepare(`
    SELECT p.id, p.barcode, p.external_barcode, p.name, p.brand, p.category, p.color,
           p.cost, p.price, p.price_wholesale, p.price_distributor,
           COALESCE(p.price_tarjeta,0) as price_tarjeta,
           p.supplier_id, s.name as supplier_name,
           p.min_stock, p.image_data, p.active,
           COALESCE(p.tn_sync,1) as tn_sync, COALESCE(p.no_sizes,0) as no_sizes,
           p.parent_product_id, COALESCE(p.is_variant,0) as is_variant,
           p.created_at, p.updated_at,
           COALESCE(SUM(ps.stock),0) as total_stock
    FROM products p
    LEFT JOIN product_sizes ps ON ps.product_id=p.id
    LEFT JOIN suppliers s ON s.id=p.supplier_id
    ${where} GROUP BY p.id ORDER BY p.name ASC LIMIT ? OFFSET ?
  `).all(...params, limit, offset)

  if (rows.length === 0) return { products: [], total: count, pages: Math.ceil(count / limit) }

  const ids = rows.map(p => p.id)
  const ph  = ids.map(() => '?').join(',')

  // One query for all sizes of this page
  const allSizes = db.prepare(
    `SELECT product_id, size, stock, min_stock, size_barcode FROM product_sizes WHERE product_id IN (${ph}) ORDER BY ${SIZE_ORDER}`
  ).all(...ids)

  // One query for all color variants of this page
  const allVariants = db.prepare(
    `SELECT v.id, v.parent_product_id, v.name, v.color, COALESCE(v.tn_sync,1) as tn_sync,
            v.image_data, v.price, v.cost, COALESCE(SUM(ps.stock),0) as total_stock
     FROM products v LEFT JOIN product_sizes ps ON ps.product_id=v.id
     WHERE v.parent_product_id IN (${ph}) AND v.active=1 GROUP BY v.id ORDER BY v.color ASC`
  ).all(...ids)

  // One query for all variant sizes
  const variantIds = allVariants.map(v => v.id)
  const allVariantSizes = variantIds.length > 0
    ? db.prepare(
        `SELECT product_id, size, stock, min_stock, size_barcode FROM product_sizes
         WHERE product_id IN (${variantIds.map(() => '?').join(',')}) ORDER BY ${SIZE_ORDER}`
      ).all(...variantIds)
    : []

  // Group in JS — O(N) linear pass instead of N round-trips
  const sizesByPid = {}
  for (const s of allSizes) {
    if (!sizesByPid[s.product_id]) sizesByPid[s.product_id] = []
    sizesByPid[s.product_id].push(s)
  }
  const variantsByPid = {}
  for (const v of allVariants) {
    if (!variantsByPid[v.parent_product_id]) variantsByPid[v.parent_product_id] = []
    variantsByPid[v.parent_product_id].push(v)
  }
  const varSizesByPid = {}
  for (const s of allVariantSizes) {
    if (!varSizesByPid[s.product_id]) varSizesByPid[s.product_id] = []
    varSizesByPid[s.product_id].push(s)
  }

  return {
    products: rows.map(p => ({
      ...p,
      sizes: sizesByPid[p.id] || [],
      variants: (variantsByPid[p.id] || []).map(v => ({ ...v, sizes: varSizesByPid[v.id] || [] })),
    })),
    total: count,
    pages: Math.ceil(count / limit),
  }
})

// ─── Get single ───────────────────────────────────────────────────────────────

ipcMain.handle('products:get', (_, id) => {
  const db = getDB()
  const p = db.prepare('SELECT * FROM products WHERE id=?').get(id)
  if (!p) return null
  p.tn_sync = p.tn_sync ?? 1
  p.sizes = db.prepare(`SELECT size, stock, min_stock, size_barcode FROM product_sizes WHERE product_id=? ORDER BY ${SIZE_ORDER}`).all(id)
  return p
})

// ─── Search (includes variants) ───────────────────────────────────────────────

ipcMain.handle('products:search', (_, { q }) => {
  const db = getDB()
  const rows = db.prepare(`
    SELECT p.id, p.barcode, p.external_barcode, p.name, p.brand, p.color, p.price, p.price_wholesale, p.price_distributor,
           COALESCE(p.price_tarjeta,0) as price_tarjeta, p.cost,
           p.image_data, p.parent_product_id, COALESCE(p.is_variant,0) as is_variant, COALESCE(p.no_sizes,0) as no_sizes
    FROM products p WHERE p.active=1 AND (p.name LIKE ? OR p.barcode LIKE ? OR p.external_barcode LIKE ?)
    LIMIT 20
  `).all(`%${q}%`, `%${q}%`, `%${q}%`)
  const sizesStmt = db.prepare(`SELECT size, stock FROM product_sizes WHERE product_id=? AND stock>0 ORDER BY ${SIZE_ORDER}`)
  return rows.map(p => ({ ...p, sizes: sizesStmt.all(p.id) }))
})

// ─── Distinct sizes currently in stock (for the size filter dropdown) ─────────

ipcMain.handle('products:sizes', () => {
  const db = getDB()
  const rows = db.prepare(`
    SELECT DISTINCT ps.size AS size
    FROM product_sizes ps JOIN products p ON p.id = ps.product_id
    WHERE p.active=1 AND ps.stock > 0 AND ps.size IS NOT NULL AND TRIM(ps.size) <> ''
    ORDER BY ${SIZE_ORDER}, ps.size
  `).all()
  return rows.map(r => r.size)
})

// ─── Products with stock in a given size (buscador por talle / filtro) ────────
// Agrupa por producto lógico (padre) y lista los colores disponibles en ese talle.

ipcMain.handle('products:bySize', (_, arg) => {
  const db = getDB()
  const size = typeof arg === 'string' ? arg : (arg?.size || '')
  const term = String(size).trim()
  if (!term) return []

  const rows = db.prepare(`
    SELECT ps.size AS size, ps.stock AS stock,
           p.id AS product_id, p.name AS name, p.category AS category,
           p.price AS price, p.cost AS cost, p.color AS color,
           COALESCE(p.is_variant,0) AS is_variant,
           COALESCE(p.parent_product_id, p.id) AS group_id,
           s.name AS supplier_name
    FROM product_sizes ps
    JOIN products p ON p.id = ps.product_id
    LEFT JOIN suppliers s ON s.id = p.supplier_id
    WHERE p.active=1 AND ps.stock > 0 AND UPPER(TRIM(ps.size)) = UPPER(?)
    ORDER BY p.category, p.name, p.color
  `).all(term)

  const groups = new Map()
  for (const r of rows) {
    let g = groups.get(r.group_id)
    if (!g) {
      g = {
        groupId: r.group_id, name: r.name, category: r.category || 'Sin categoría',
        price: r.price, supplier: r.supplier_name || '', size: r.size,
        totalStock: 0, colors: [],
      }
      groups.set(r.group_id, g)
    }
    g.colors.push({
      productId: r.product_id, color: r.color || 'Único',
      stock: r.stock, price: r.price, cost: r.cost || 0, size: r.size,
    })
    g.totalStock += r.stock
    // El precio / nombre / categoría "canónicos" salen de la fila padre si existe.
    if (!r.is_variant) { g.name = r.name; g.category = r.category || g.category; g.price = r.price }
  }

  return [...groups.values()].sort((a, b) =>
    (a.category || '').localeCompare(b.category || '', 'es') || a.name.localeCompare(b.name, 'es'))
})

// ─── Search by barcode (product or size barcode) — for scanner ────────────────

ipcMain.handle('products:searchByBarcode', (_, code) => {
  if (!code) return null
  const db = getDB()
  const sizesQ = `SELECT size, stock, size_barcode FROM product_sizes WHERE product_id=? ORDER BY ${SIZE_ORDER}`

  // 1. Código de barras del fabricante (external_barcode) — tiene prioridad sobre el
  //    código interno DELPA. Defensivo por si la columna aún no existe (DB muy vieja).
  try {
    const byExternal = db.prepare(
      'SELECT id, barcode, name, brand, color, price, price_wholesale, price_distributor, COALESCE(price_tarjeta,0) as price_tarjeta, cost, image_data, COALESCE(no_sizes,0) as no_sizes FROM products WHERE active=1 AND external_barcode=?'
    ).get(code)
    if (byExternal) {
      byExternal.sizes = db.prepare(sizesQ).all(byExternal.id)
      byExternal.matchedSize = null
      return byExternal
    }
  } catch {}

  // 2. Código interno DELPA (products.barcode)
  const byProduct = db.prepare(
    'SELECT id, barcode, name, brand, color, price, price_wholesale, price_distributor, COALESCE(price_tarjeta,0) as price_tarjeta, cost, image_data, COALESCE(no_sizes,0) as no_sizes FROM products WHERE active=1 AND barcode=?'
  ).get(code)
  if (byProduct) {
    byProduct.sizes = db.prepare(sizesQ).all(byProduct.id)
    byProduct.matchedSize = null
    return byProduct
  }

  // 3. Size-level barcode (may not exist on very old DBs — wrap defensively)
  try {
    const bySize = db.prepare(`
      SELECT p.id, p.barcode, p.name, p.brand, p.color, p.price, p.price_wholesale, p.price_distributor,
             COALESCE(p.price_tarjeta,0) as price_tarjeta, p.cost, p.image_data,
             COALESCE(p.no_sizes,0) as no_sizes,
             ps.size AS matched_size, ps.stock AS matched_stock
      FROM product_sizes ps JOIN products p ON p.id=ps.product_id
      WHERE p.active=1 AND ps.size_barcode=? LIMIT 1
    `).get(code)
    if (bySize) {
      bySize.sizes = db.prepare(sizesQ).all(bySize.id)
      bySize.matchedSize = bySize.matched_size  // e.g. 'M'
      bySize.matchedStock = bySize.matched_stock
      return bySize
    }
  } catch {}

  return null
})

// ─── Get variants for a product ───────────────────────────────────────────────

ipcMain.handle('products:getVariants', (_, parentId) => {
  const db = getDB()
  const rows = db.prepare(`
    SELECT v.id, v.name, v.color, v.price, v.cost, v.image_data, COALESCE(v.tn_sync,1) as tn_sync,
           COALESCE(SUM(ps.stock),0) as total_stock
    FROM products v LEFT JOIN product_sizes ps ON ps.product_id=v.id
    WHERE v.parent_product_id=? AND v.active=1 GROUP BY v.id ORDER BY v.color ASC
  `).all(parentId)
  const sizesStmt = db.prepare(`SELECT size, stock, min_stock, size_barcode FROM product_sizes WHERE product_id=? ORDER BY ${SIZE_ORDER}`)
  return rows.map(v => ({ ...v, sizes: sizesStmt.all(v.id) }))
})

// ─── Create ───────────────────────────────────────────────────────────────────

ipcMain.handle('products:create', (_, data) => {
  const db = getDB()
  const { barcode, external_barcode, name, brand, category, color, cost, price, price_wholesale, price_distributor, price_tarjeta, supplier_id, min_stock, image_data, sizes = [], tn_sync = 1, no_sizes = 0, unit_measure = '' } = data
  let createdBy = ''
  try { createdBy = require('./auth').getCurrentSession()?.username || '' } catch {}
  const run = db.transaction(() => {
    const { lastInsertRowid: id } = db.prepare(`
      INSERT INTO products (barcode,external_barcode,name,brand,category,color,cost,price,price_wholesale,price_distributor,price_tarjeta,supplier_id,min_stock,image_data,tn_sync,no_sizes,unit_measure)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
    `).run(barcode || null, (external_barcode && String(external_barcode).trim()) || null,
           name, brand || '', category || '', color || '',
           cost || 0, price, Number(price_wholesale) || 0, Number(price_distributor) || 0,
           Number(price_tarjeta) || 0, supplier_id || null,
           min_stock || 5, image_data || '', tn_sync ? 1 : 0, no_sizes ? 1 : 0, unit_measure || '')
    const ins = db.prepare(`INSERT INTO product_sizes (product_id,size,stock,min_stock) VALUES (?,?,?,?) ON CONFLICT(product_id,size) DO UPDATE SET stock=excluded.stock,min_stock=excluded.min_stock`)
    for (const s of sizes) if (s.size) ins.run(id, s.size, s.stock || 0, s.min_stock || 2)
    db.prepare(`INSERT INTO audit_log (action,module,entity_id,description,new_data) VALUES ('CREATE','products',?,?,?)`)
      .run(id, `Producto creado: ${name}${createdBy ? ` (por ${createdBy})` : ''}`, JSON.stringify({ name, price, cost, createdBy }))
    return id
  })
  const id = run()
  if (!barcode) {
    try { db.prepare('UPDATE products SET barcode=? WHERE id=? AND barcode IS NULL').run(genEAN13(id), id) } catch {}
  }
  generateSizeBarcodes(db, id)
  return id
})

// ─── Create variant ───────────────────────────────────────────────────────────

ipcMain.handle('products:createVariant', (_, data) => {
  const db = getDB()
  // Accept both parentProductId (from frontend) and parentId (legacy)
  const resolvedParentId = data.parentProductId || data.parentId
  const { color, barcode, price, cost, image_data, sizes = [], tn_sync = 1 } = data
  const parent = db.prepare('SELECT * FROM products WHERE id=?').get(resolvedParentId)
  if (!parent) return { ok: false, error: 'Producto padre no encontrado' }
  const run = db.transaction(() => {
    const { lastInsertRowid: id } = db.prepare(`
      INSERT INTO products (name,barcode,brand,category,color,cost,price,min_stock,image_data,tn_sync,parent_product_id,is_variant)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,1)
    `).run(parent.name, barcode || null, parent.brand || '', parent.category || '', color || '',
           cost !== undefined ? cost : parent.cost,
           price !== undefined ? price : parent.price,
           parent.min_stock, image_data || '', tn_sync ? 1 : 0, resolvedParentId)
    const ins = db.prepare(`INSERT INTO product_sizes (product_id,size,stock,min_stock) VALUES (?,?,?,?) ON CONFLICT(product_id,size) DO UPDATE SET stock=excluded.stock,min_stock=excluded.min_stock`)
    for (const s of sizes) if (s.size) ins.run(id, s.size, s.stock || 0, s.min_stock || 2)
    return id
  })
  const varId = run()
  if (!barcode) {
    try { db.prepare('UPDATE products SET barcode=? WHERE id=? AND barcode IS NULL').run(genEAN13(varId), varId) } catch {}
  }
  generateSizeBarcodes(db, varId)
  return { ok: true, id: varId }
})

// ─── Update ───────────────────────────────────────────────────────────────────

ipcMain.handle('products:update', (_, { id, ...data }) => {
  const db = getDB()
  const { barcode, external_barcode, name, brand, category, color, cost, price, price_wholesale, price_distributor, price_tarjeta, supplier_id, min_stock, image_data, sizes = [], tn_sync, no_sizes, unit_measure, changedBy } = data
  const extVal = external_barcode !== undefined ? ((external_barcode && String(external_barcode).trim()) || null) : undefined
  const run = db.transaction(() => {
    // Registrar cambio de precio si cambió
    const current = db.prepare('SELECT price, name FROM products WHERE id=?').get(id)
    if (current && price !== undefined && Number(price) !== Number(current.price)) {
      try {
        db.prepare(
          'INSERT INTO price_history (product_id, product_name, old_price, new_price, changed_by) VALUES (?,?,?,?,?)'
        ).run(id, current.name || name, current.price, Number(price), changedBy || 'usuario')
      } catch {}
    }

    const tnVal = tn_sync !== undefined ? (tn_sync ? 1 : 0) : 1
    // Si el payload no trae external_barcode (callers que no lo mandan), conservar el actual.
    let finalExt = extVal
    if (finalExt === undefined) {
      try { finalExt = db.prepare('SELECT external_barcode FROM products WHERE id=?').get(id)?.external_barcode ?? null } catch { finalExt = null }
    }
    // Precios de lista: si el payload no los trae, conservar los actuales.
    let finalPW = price_wholesale !== undefined ? (Number(price_wholesale) || 0) : undefined
    let finalPD = price_distributor !== undefined ? (Number(price_distributor) || 0) : undefined
    if (finalPW === undefined || finalPD === undefined) {
      let cur = {}
      try { cur = db.prepare('SELECT price_wholesale, price_distributor FROM products WHERE id=?').get(id) || {} } catch {}
      if (finalPW === undefined) finalPW = cur.price_wholesale ?? 0
      if (finalPD === undefined) finalPD = cur.price_distributor ?? 0
    }
    // Precio de lista (tarjeta) y proveedor: si el payload no los trae, conservar los actuales.
    let finalPT = price_tarjeta !== undefined ? (Number(price_tarjeta) || 0) : undefined
    let finalSup = supplier_id !== undefined ? (supplier_id || null) : undefined
    if (finalPT === undefined || finalSup === undefined) {
      let cur2 = {}
      try { cur2 = db.prepare('SELECT price_tarjeta, supplier_id FROM products WHERE id=?').get(id) || {} } catch {}
      if (finalPT === undefined) finalPT = cur2.price_tarjeta ?? 0
      if (finalSup === undefined) finalSup = cur2.supplier_id ?? null
    }
    // Talle único: si el payload no lo trae, conservar el actual.
    let finalNS = no_sizes !== undefined ? (no_sizes ? 1 : 0) : undefined
    if (finalNS === undefined) {
      try { finalNS = db.prepare('SELECT no_sizes FROM products WHERE id=?').get(id)?.no_sizes ? 1 : 0 } catch { finalNS = 0 }
    }
    // Unidad de medida: si el payload no la trae, conservar la actual.
    let finalUM = unit_measure !== undefined ? String(unit_measure || '') : undefined
    if (finalUM === undefined) {
      try { finalUM = db.prepare('SELECT unit_measure FROM products WHERE id=?').get(id)?.unit_measure ?? '' } catch { finalUM = '' }
    }
    if (image_data !== undefined) {
      db.prepare(`UPDATE products SET barcode=?,external_barcode=?,name=?,brand=?,category=?,color=?,cost=?,price=?,price_wholesale=?,price_distributor=?,price_tarjeta=?,supplier_id=?,min_stock=?,image_data=?,tn_sync=?,no_sizes=?,unit_measure=?,updated_at=CURRENT_TIMESTAMP WHERE id=?`)
        .run(barcode || null, finalExt, name, brand || '', category || '', color || '', cost || 0, price, finalPW, finalPD, finalPT, finalSup, min_stock || 5, image_data, tnVal, finalNS, finalUM, id)
    } else {
      db.prepare(`UPDATE products SET barcode=?,external_barcode=?,name=?,brand=?,category=?,color=?,cost=?,price=?,price_wholesale=?,price_distributor=?,price_tarjeta=?,supplier_id=?,min_stock=?,tn_sync=?,no_sizes=?,unit_measure=?,updated_at=CURRENT_TIMESTAMP WHERE id=?`)
        .run(barcode || null, finalExt, name, brand || '', category || '', color || '', cost || 0, price, finalPW, finalPD, finalPT, finalSup, min_stock || 5, tnVal, finalNS, finalUM, id)
    }
    if (sizes.length > 0) {
      const validSizes = sizes.filter(s => s.size && String(s.size).trim() !== '')
      const upsert = db.prepare(`INSERT INTO product_sizes (product_id,size,stock,min_stock) VALUES (?,?,?,?) ON CONFLICT(product_id,size) DO UPDATE SET stock=excluded.stock,min_stock=excluded.min_stock`)
      // Un cambio de stock al editar el producto es un ajuste manual (atribuido al usuario).
      setCtx(db, { tipo: 'ajuste', usuario: changedBy || null, detalle: `Ajuste manual — ${name}` })
      for (const s of validSizes) upsert.run(id, s.size, s.stock || 0, s.min_stock || 2)
      resetCtx(db)
      if (validSizes.length > 0) {
        const names = validSizes.map(s => s.size)
        db.prepare(`DELETE FROM product_sizes WHERE product_id=? AND size NOT IN (${names.map(() => '?').join(',')})`)
          .run(id, ...names)
      }
    }
    db.prepare(`INSERT INTO audit_log (action,module,entity_id,description) VALUES ('UPDATE','products',?,?)`)
      .run(id, `Producto actualizado: ${name}`)
    return true
  })
  const result = run()
  generateSizeBarcodes(db, id)
  try { require('../lib/centralPortalPing').syncRedPrecios(db) } catch {}
  // Portal web (v3.3.12): editar el producto puede cambiar el stock de sus talles
  // (ajuste manual) → refrescar el portal (debounce 30 s). Best-effort tras el commit.
  try { require('../lib/centralPortalPing').schedulePortalSync(db) } catch {}
  try { require('./driveStock').scheduleDriveStockExport(db) } catch {}
  return result
})

// Actualiza SOLO el precio de venta (usado por la vendedora — no toca otros campos).
// Registra el cambio en price_history con el usuario de la sesión.
ipcMain.handle('products:updatePrice', (_, { id, price } = {}) => {
  const db = getDB()
  const newPrice = Number(price)
  if (!id) throw new Error('Producto no especificado')
  if (isNaN(newPrice) || newPrice < 0) throw new Error('Precio inválido')
  const current = db.prepare('SELECT price, name FROM products WHERE id=?').get(id)
  if (!current) throw new Error('Producto no encontrado')

  let changedBy = 'usuario'
  try { changedBy = require('./auth').getCurrentSession()?.username || 'usuario' } catch {}

  const run = db.transaction(() => {
    if (Number(newPrice) !== Number(current.price)) {
      try {
        db.prepare(
          'INSERT INTO price_history (product_id, product_name, old_price, new_price, changed_by) VALUES (?,?,?,?,?)'
        ).run(id, current.name, current.price, newPrice, changedBy)
      } catch {}
    }
    db.prepare('UPDATE products SET price=?, updated_at=CURRENT_TIMESTAMP WHERE id=?').run(newPrice, id)
    db.prepare(`INSERT INTO audit_log (action,module,entity_id,description) VALUES ('UPDATE','products',?,?)`)
      .run(id, `Precio actualizado: ${current.name} $${current.price} → $${newPrice} (${changedBy})`)
    return true
  })
  const result = run()
  // Sincronizar precios de red al VPS (si hay código de red) — fire-and-forget.
  try { require('../lib/centralPortalPing').syncRedPrecios(db) } catch {}
  return result
})

// ─── Price history ────────────────────────────────────────────────────────────

ipcMain.handle('products:priceHistory', (_, productId) => {
  return getDB().prepare(
    'SELECT * FROM price_history WHERE product_id=? ORDER BY changed_at DESC LIMIT 100'
  ).all(productId)
})

// ─── Delete ───────────────────────────────────────────────────────────────────

ipcMain.handle('products:delete', (_, id) => {
  const db = getDB()
  const p = db.prepare('SELECT name FROM products WHERE id=?').get(id)
  db.prepare('UPDATE products SET active=0 WHERE id=?').run(id)
  db.prepare('UPDATE products SET active=0 WHERE parent_product_id=?').run(id)
  db.prepare(`INSERT INTO audit_log (action,module,entity_id,description) VALUES ('DELETE','products',?,?)`).run(id, `Producto eliminado: ${p?.name}`)
  return true
})

// ─── Set TN sync for one product ─────────────────────────────────────────────

ipcMain.handle('products:setTnSync', (_, { id, value }) => {
  getDB().prepare('UPDATE products SET tn_sync=? WHERE id=?').run(value ? 1 : 0, id)
  return true
})

// ─── Bulk actions ─────────────────────────────────────────────────────────────

// Reconstruye el WHERE del listado (products:list) para resolver TODOS los ids que matchean
// los filtros activos, ignorando la paginación. Solo productos lógicos (padres), no variantes.
function resolveFilteredIds(db, filters = {}) {
  const { search = '', category = '', brand = '' } = filters || {}
  let where = 'WHERE p.active=1 AND (p.parent_product_id IS NULL OR p.is_variant=0)'
  const params = []
  if (search) {
    where += ' AND (p.name LIKE ? OR p.barcode LIKE ? OR p.external_barcode LIKE ? OR p.brand LIKE ?)'
    params.push(`%${search}%`, `%${search}%`, `%${search}%`, `%${search}%`)
  }
  if (category) { where += ' AND p.category=?'; params.push(category) }
  if (brand)    { where += ' AND p.brand=?';    params.push(brand) }
  return db.prepare(`SELECT p.id FROM products p ${where} ORDER BY p.id`).all(...params).map(r => r.id)
}

ipcMain.handle('products:bulkAction', (_, payload = {}) => {
  const { action, value, selectAll = false, filters = {} } = payload
  const db = getDB()
  // Con selectAll, los ids salen de los filtros (toda la tabla o el resultado del filtro),
  // no de la selección de la página. Si no, se usan los ids que mandó el renderer.
  const ids = selectAll ? resolveFilteredIds(db, filters) : payload.ids
  if (!Array.isArray(ids) || ids.length === 0) return { ok: false, error: 'Sin productos seleccionados' }
  const ph = ids.map(() => '?').join(',')
  try {
    // Todo en una sola transacción: atómico tanto para la página como para "todos".
    const tx = db.transaction(() => {
      if (action === 'delete') {
        db.prepare(`UPDATE products SET active=0 WHERE id IN (${ph})`).run(...ids)
        db.prepare(`UPDATE products SET active=0 WHERE parent_product_id IN (${ph})`).run(...ids)
      } else if (action === 'setTnSync') {
        db.prepare(`UPDATE products SET tn_sync=? WHERE id IN (${ph})`).run(value ? 1 : 0, ...ids)
      } else if (action === 'setCategory') {
        db.prepare(`UPDATE products SET category=? WHERE id IN (${ph})`).run(value || '', ...ids)
      } else if (action === 'setSupplier') {
        // value = id del proveedor (o null/'' para quitar proveedor).
        const sup = value ? Number(value) : null
        db.prepare(`UPDATE products SET supplier_id=?, updated_at=CURRENT_TIMESTAMP WHERE id IN (${ph})`).run(sup, ...ids)
      } else if (action === 'setNoSizes') {
        // Marcar/desmarcar "sin talle" (talle único) en lote. Al marcar (value=1) se consolida
        // todo el stock de cada producto en una única fila genérica 'Único'. Al desmarcar (value=0)
        // solo se baja el flag: los talles reales se recargan editando el producto.
        const flag = value ? 1 : 0
        db.prepare(`UPDATE products SET no_sizes=?, updated_at=CURRENT_TIMESTAMP WHERE id IN (${ph})`).run(flag, ...ids)
        if (flag === 1) {
          const totalStmt = db.prepare('SELECT COALESCE(SUM(stock),0) s, COALESCE(MAX(min_stock),0) m FROM product_sizes WHERE product_id=?')
          const del = db.prepare('DELETE FROM product_sizes WHERE product_id=?')
          const ins = db.prepare("INSERT INTO product_sizes (product_id,size,stock,min_stock) VALUES (?,?,?,?)")
          // Reestructura interna (consolidar talles en 'Único'): el stock total no cambia,
          // así que NO se registra como movimiento.
          setCtx(db, { suppress: 1 })
          for (const id of ids) {
            const t = totalStmt.get(id)
            del.run(id)
            ins.run(id, 'Único', t.s || 0, t.m || 0)
          }
          resetCtx(db)
        }
      } else if (action === 'applyDiscount') {
        const pct = Math.max(0, Math.min(99, Number(value) || 0))
        const factor = (100 - pct) / 100
        db.prepare(`UPDATE products SET price=ROUND(price*?,2) WHERE id IN (${ph})`).run(factor, ...ids)
      } else {
        throw new Error('Acción desconocida')
      }
    })
    tx()
    if (action === 'setNoSizes' && (value ? 1 : 0) === 1) { for (const id of ids) generateSizeBarcodes(db, id) }
    return { ok: true, affected: ids.length }
  } catch (e) {
    return { ok: false, error: e.message }
  }
})

// ─── Export CSV ───────────────────────────────────────────────────────────────

ipcMain.handle('products:exportCSV', async () => {
  const { filePath, canceled } = await dialog.showSaveDialog({
    title: 'Exportar productos',
    defaultPath: `productos-${new Date().toISOString().slice(0,10)}.csv`,
    filters: [{ name: 'CSV', extensions: ['csv'] }],
  })
  if (canceled || !filePath) return { ok: false, canceled: true }

  const db = getDB()
  const products = db.prepare(
    `SELECT p.id,p.barcode,p.name,p.brand,p.category,p.color,p.cost,p.price,p.min_stock,
            COALESCE(p.tn_sync,1) as tn_sync, COALESCE(p.no_sizes,0) as no_sizes
     FROM products p WHERE p.active=1 ORDER BY p.name ASC`
  ).all()

  const ALL_SIZES = ['34','36','38','40','42','44','46','48','50','XS','S','M','L','XL','XXL','XXXL']
  const sizesStmt = db.prepare('SELECT size,stock FROM product_sizes WHERE product_id=?')
  const esc = v => { const s = String(v??''); return s.includes(';')||s.includes('"')||s.includes('\n') ? `"${s.replace(/"/g,'""')}"` : s }

  const headers = ['id','barcode','name','brand','category','color','cost','price','min_stock','tn_sync','no_sizes','stock_unico',
    ...ALL_SIZES.map(s=>`stock_${s}`)]
  const lines = [headers.join(';')]
  for (const p of products) {
    const sm = Object.fromEntries(sizesStmt.all(p.id).map(s=>[s.size,s.stock]))
    // Productos sin talle: el stock vive en la fila 'Único' → se exporta en stock_unico.
    const stockUnico = p.no_sizes ? (sm['Único'] ?? 0) : 0
    lines.push([p.id,p.barcode||'',p.name,p.brand||'',p.category||'',p.color||'',
      p.cost,p.price,p.min_stock,p.tn_sync,p.no_sizes,stockUnico,...ALL_SIZES.map(s=>sm[s]??0)].map(esc).join(';'))
  }
  fs.writeFileSync(filePath, '﻿' + lines.join('\n'), 'utf8')
  return { ok: true, exported: products.length, filePath }
})

// ─── CSV template ─────────────────────────────────────────────────────────────

ipcMain.handle('products:csvTemplate', async () => {
  const { filePath, canceled } = await dialog.showSaveDialog({
    title: 'Guardar plantilla CSV',
    defaultPath: 'plantilla-productos.csv',
    filters: [{ name: 'CSV', extensions: ['csv'] }],
  })
  if (canceled || !filePath) return { ok: false, canceled: true }
  const ALL_SIZES = ['34','36','38','40','42','44','46','48','50','XS','S','M','L','XL','XXL','XXXL']
  // no_sizes=1 → producto sin talle (accesorios/cosmética); su stock va en stock_unico.
  const h = ['barcode','name','brand','category','color','cost','price','min_stock','no_sizes','stock_unico',...ALL_SIZES.map(s=>`stock_${s}`)]
  // Ejemplo 1: prenda con talles. Ejemplo 2: accesorio sin talle (no_sizes=1, stock en stock_unico).
  const ex1 = ['7790001234567','Jean clásico','Levis','Jeans','Azul marino','3500','8900','5','0','0',
    ...ALL_SIZES.map(s=>['40','42'].includes(s)?'10':'0')]
  const ex2 = ['7790009876543','Collar plata','','Accesorios','Plata','1200','3500','3','1','25',
    ...ALL_SIZES.map(()=> '0')]
  fs.writeFileSync(filePath, '﻿' + [h.join(';'), ex1.join(';'), ex2.join(';')].join('\n'), 'utf8')
  return { ok: true, filePath }
})

// ─── Import CSV ───────────────────────────────────────────────────────────────

ipcMain.handle('products:importCSV', async () => {
  const { filePaths, canceled } = await dialog.showOpenDialog({
    title: 'Importar productos desde CSV',
    filters: [{ name: 'CSV', extensions: ['csv','txt'] }],
    properties: ['openFile'],
  })
  if (canceled || !filePaths?.length) return { ok: false, canceled: true }

  const db = getDB()
  const raw = fs.readFileSync(filePaths[0], 'utf8').replace(/^﻿/, '')
  const lines = raw.split(/\r?\n/).filter(l => l.trim())
  if (lines.length < 2) return { ok: false, error: 'Archivo vacío' }

  const sep = lines[0].includes(';') ? ';' : ','
  const parseRow = line => {
    const f=[]; let cur='', inQ=false
    for (let i=0;i<line.length;i++) {
      const ch=line[i]
      if(inQ){if(ch==='"'&&line[i+1]==='"'){cur+='"';i++}else if(ch==='"')inQ=false;else cur+=ch}
      else{if(ch==='"')inQ=true;else if(ch===sep){f.push(cur.trim());cur=''}else cur+=ch}
    }
    f.push(cur.trim()); return f
  }

  const headers = parseRow(lines[0]).map(h => h.toLowerCase().trim())
  const ALL_SIZES = ['34','36','38','40','42','44','46','48','50','XS','S','M','L','XL','XXL','XXXL']
  const col = n => headers.indexOf(n)
  // Resuelve el índice de la primera cabecera presente entre varios alias.
  const colAny = (...names) => { for (const n of names) { const i = headers.indexOf(n); if (i>=0) return i } return -1 }
  const TRUE_VALS = new Set(['1','si','sí','true','x','yes','verdadero'])
  // Columnas "sin talle": acepta no_sizes/sin_talle y stock_unico/stock_único/stock_total.
  const nsCol = colAny('no_sizes','sin_talle')
  const suCol = colAny('stock_unico','stock_único','stock_total')

  let imported=0, updated=0, errors=0, errorList=[]
  const upsertSize = db.prepare(`INSERT INTO product_sizes (product_id,size,stock,min_stock) VALUES (?,?,?,2) ON CONFLICT(product_id,size) DO UPDATE SET stock=excluded.stock`)

  for (let i=1;i<lines.length;i++) {
    try {
      const row = parseRow(lines[i])
      const name = col('name')>=0 ? row[col('name')] : ''
      if (!name) continue
      const barcode  = col('barcode')>=0   ? (row[col('barcode')]||null)  : null
      const brand    = col('brand')>=0     ? row[col('brand')]    : ''
      const category = col('category')>=0  ? row[col('category')] : ''
      const color    = col('color')>=0     ? row[col('color')]    : ''
      const cost     = parseFloat(row[col('cost')]||'0')||0
      const price    = parseFloat(row[col('price')]||'0')||0
      const minStock = parseInt(row[col('min_stock')]||'5',10)||5
      // Flag sin talle: si la columna no está en el CSV → null (no se toca; nuevos = 0).
      const noSizesVal = nsCol>=0 ? (TRUE_VALS.has(String(row[nsCol]||'').trim().toLowerCase()) ? 1 : 0) : null

      let productId, effNoSizes
      const existing = barcode
        ? db.prepare('SELECT id, COALESCE(no_sizes,0) as no_sizes FROM products WHERE barcode=? AND active=1').get(barcode)
        : db.prepare('SELECT id, COALESCE(no_sizes,0) as no_sizes FROM products WHERE lower(trim(name))=lower(trim(?)) AND active=1').get(name)

      if (existing) {
        // Si el CSV no trae la columna, se conserva el flag actual del producto.
        effNoSizes = noSizesVal !== null ? noSizesVal : existing.no_sizes
        db.prepare(`UPDATE products SET name=?,brand=?,category=?,color=?,cost=?,price=?,min_stock=?,no_sizes=?,updated_at=CURRENT_TIMESTAMP WHERE id=?`)
          .run(name,brand,category,color,cost,price,minStock,effNoSizes,existing.id)
        productId=existing.id; updated++
      } else {
        effNoSizes = noSizesVal === 1 ? 1 : 0
        const {lastInsertRowid} = db.prepare(
          `INSERT INTO products (barcode,name,brand,category,color,cost,price,min_stock,no_sizes) VALUES (?,?,?,?,?,?,?,?,?)`
        ).run(barcode,name,brand,category,color,cost,price,minStock,effNoSizes)
        productId=lastInsertRowid; imported++
      }
      if (effNoSizes === 1) {
        // Producto sin talle: todo el stock en la fila única 'Único'.
        const stk = suCol>=0 ? (parseInt(row[suCol]||'0',10)||0) : 0
        db.prepare("DELETE FROM product_sizes WHERE product_id=? AND size<>'Único'").run(productId)
        upsertSize.run(productId,'Único',stk)
      } else {
        for (const sz of ALL_SIZES) {
          const c=col(`stock_${sz}`); if(c<0) continue
          const stk=parseInt(row[c]||'0',10)||0
          if(stk>0) upsertSize.run(productId,sz,stk)
        }
      }
      generateSizeBarcodes(db, productId)
    } catch(e) { errors++; errorList.push(`Fila ${i+1}: ${e.message}`) }
  }
  return { ok:true, imported, updated, errors, errorList: errorList.slice(0,10) }
})
