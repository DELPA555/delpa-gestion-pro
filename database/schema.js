function addColumnIfMissing(db, table, column, definition) {
  try {
    const info = db.prepare(`PRAGMA table_info("${table}")`).all()
    if (!info.find(c => c.name === column)) {
      db.exec(`ALTER TABLE "${table}" ADD COLUMN ${column} ${definition}`)
      console.log(`[DB Migration] Columna '${column}' agregada a tabla '${table}'`)
    }
  } catch (e) {
    console.error(`[DB Migration] Error en migración '${column}' → '${table}':`, e.message)
  }
}

function createTables(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS products (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      barcode TEXT UNIQUE,
      external_barcode TEXT DEFAULT NULL,
      name TEXT NOT NULL,
      brand TEXT DEFAULT '',
      category TEXT DEFAULT '',
      color TEXT DEFAULT '',
      cost REAL DEFAULT 0,
      price REAL NOT NULL DEFAULT 0,
      price_wholesale REAL NOT NULL DEFAULT 0,
      price_distributor REAL NOT NULL DEFAULT 0,
      min_stock INTEGER DEFAULT 5,
      image_data TEXT DEFAULT '',
      active INTEGER DEFAULT 1,
      no_sizes INTEGER DEFAULT 0,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS product_sizes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      product_id INTEGER NOT NULL,
      size TEXT NOT NULL,
      stock INTEGER DEFAULT 0,
      min_stock INTEGER DEFAULT 2,
      size_barcode TEXT DEFAULT NULL,
      tn_last_synced DATETIME DEFAULT NULL,
      stock_modified_at DATETIME DEFAULT NULL,
      FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE CASCADE,
      UNIQUE(product_id, size)
    );

    CREATE TABLE IF NOT EXISTS clients (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      phone TEXT DEFAULT '',
      dni TEXT DEFAULT '',
      email TEXT DEFAULT '',
      address TEXT DEFAULT '',
      notes TEXT DEFAULT '',
      balance REAL DEFAULT 0,
      active INTEGER DEFAULT 1,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      birth_date TEXT DEFAULT '',
      city TEXT DEFAULT '',
      province TEXT DEFAULT '',
      total_spent REAL DEFAULT 0,
      purchase_count INTEGER DEFAULT 0,
      last_purchase TEXT DEFAULT '',
      points INTEGER DEFAULT 0,
      price_list TEXT NOT NULL DEFAULT 'publico'
    );

    CREATE TABLE IF NOT EXISTS cashbox (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      opening_cash REAL DEFAULT 0,
      real_cash REAL,
      closing_cash REAL,
      difference REAL,
      status TEXT DEFAULT 'open',
      notes TEXT DEFAULT '',
      opened_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      closed_at DATETIME
    );

    CREATE TABLE IF NOT EXISTS sales (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      client_id INTEGER,
      total REAL NOT NULL,
      subtotal REAL NOT NULL DEFAULT 0,
      discount REAL DEFAULT 0,
      payment_method TEXT NOT NULL,
      notes TEXT DEFAULT '',
      cashbox_id INTEGER,
      voided INTEGER DEFAULT 0,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (client_id) REFERENCES clients(id),
      FOREIGN KEY (cashbox_id) REFERENCES cashbox(id)
    );

    CREATE TABLE IF NOT EXISTS sale_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      sale_id INTEGER NOT NULL,
      product_id INTEGER NOT NULL,
      product_name TEXT NOT NULL,
      size TEXT NOT NULL,
      quantity INTEGER NOT NULL,
      unit_price REAL NOT NULL,
      unit_cost REAL DEFAULT 0,
      discount REAL DEFAULT 0,
      FOREIGN KEY (sale_id) REFERENCES sales(id) ON DELETE CASCADE,
      FOREIGN KEY (product_id) REFERENCES products(id)
    );

    CREATE TABLE IF NOT EXISTS suppliers (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      cuit TEXT DEFAULT '',
      phone TEXT DEFAULT '',
      email TEXT DEFAULT '',
      address TEXT DEFAULT '',
      cbu TEXT DEFAULT '',
      alias_cbu TEXT DEFAULT '',
      notes TEXT DEFAULT '',
      balance REAL DEFAULT 0,
      active INTEGER DEFAULT 1,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS purchases (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      supplier_id INTEGER,
      invoice_number TEXT DEFAULT '',
      total REAL NOT NULL,
      paid REAL DEFAULT 0,
      due_date TEXT DEFAULT '',
      notes TEXT DEFAULT '',
      status TEXT DEFAULT 'pending',
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (supplier_id) REFERENCES suppliers(id)
    );

    CREATE TABLE IF NOT EXISTS purchase_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      purchase_id INTEGER NOT NULL,
      product_id INTEGER NOT NULL,
      product_name TEXT NOT NULL,
      size TEXT NOT NULL,
      quantity INTEGER NOT NULL,
      unit_cost REAL NOT NULL,
      FOREIGN KEY (purchase_id) REFERENCES purchases(id) ON DELETE CASCADE,
      FOREIGN KEY (product_id) REFERENCES products(id)
    );

    CREATE TABLE IF NOT EXISTS expenses (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      concept TEXT NOT NULL,
      category TEXT DEFAULT 'General',
      amount REAL NOT NULL,
      payment_method TEXT DEFAULT 'Efectivo',
      cashbox_id INTEGER,
      notes TEXT DEFAULT '',
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (cashbox_id) REFERENCES cashbox(id)
    );

    CREATE TABLE IF NOT EXISTS account_movements (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      client_id INTEGER NOT NULL,
      type TEXT NOT NULL,
      amount REAL NOT NULL,
      sale_id INTEGER,
      notes TEXT DEFAULT '',
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (client_id) REFERENCES clients(id),
      FOREIGN KEY (sale_id) REFERENCES sales(id)
    );

    CREATE TABLE IF NOT EXISTS supplier_payments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      supplier_id INTEGER NOT NULL,
      purchase_id INTEGER,
      amount REAL NOT NULL,
      payment_method TEXT DEFAULT 'Transferencia',
      notes TEXT DEFAULT '',
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (supplier_id) REFERENCES suppliers(id),
      FOREIGN KEY (purchase_id) REFERENCES purchases(id)
    );

    CREATE TABLE IF NOT EXISTS invoices (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      sale_id INTEGER,
      type TEXT NOT NULL,
      number TEXT DEFAULT '',
      client_name TEXT DEFAULT '',
      client_dni TEXT DEFAULT '',
      client_address TEXT DEFAULT '',
      total REAL NOT NULL,
      items_json TEXT DEFAULT '[]',
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (sale_id) REFERENCES sales(id)
    );

    CREATE TABLE IF NOT EXISTS audit_log (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      action TEXT NOT NULL,
      module TEXT NOT NULL,
      entity_id INTEGER,
      description TEXT DEFAULT '',
      old_data TEXT DEFAULT '',
      new_data TEXT DEFAULT '',
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS paused_sales (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      items_json TEXT NOT NULL,
      client_id INTEGER,
      client_name TEXT DEFAULT '',
      discount REAL DEFAULT 0,
      discount_type TEXT DEFAULT 'amount',
      payment_method TEXT DEFAULT 'Efectivo',
      total REAL DEFAULT 0,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );

    -- Modo entrenamiento: ventas de práctica (NO afectan stock/caja/datos reales).
    -- Se vacía al desactivar el modo entrenamiento.
    CREATE TABLE IF NOT EXISTS sales_training (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      items_json TEXT NOT NULL,
      client_name TEXT DEFAULT '',
      seller_name TEXT DEFAULT '',
      total REAL DEFAULT 0,
      payment_method TEXT DEFAULT 'Efectivo',
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );

    -- Logs TÉCNICOS (diagnóstico): errores, queries lentas, operaciones críticas.
    -- Distinto de audit_log (auditoría de negocio). Auto-purga a 1000 registros.
    CREATE TABLE IF NOT EXISTS tech_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      level TEXT NOT NULL DEFAULT 'info',   -- error | warn | info
      module TEXT DEFAULT '',
      message TEXT NOT NULL,
      detail TEXT DEFAULT '',
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );

    CREATE INDEX IF NOT EXISTS idx_products_barcode ON products(barcode);
    CREATE INDEX IF NOT EXISTS idx_products_name ON products(name);
    CREATE INDEX IF NOT EXISTS idx_products_active ON products(active);
    CREATE INDEX IF NOT EXISTS idx_product_sizes_product_id ON product_sizes(product_id);
    CREATE INDEX IF NOT EXISTS idx_sales_created_at ON sales(created_at);
    -- Compuesto para los filtros del dashboard (voided=0 AND created_at rango/día)
    CREATE INDEX IF NOT EXISTS idx_sales_voided_created ON sales(voided, created_at);
    CREATE INDEX IF NOT EXISTS idx_sales_client_id ON sales(client_id);
    CREATE INDEX IF NOT EXISTS idx_sales_cashbox_id ON sales(cashbox_id);
    CREATE INDEX IF NOT EXISTS idx_sale_items_sale_id ON sale_items(sale_id);
    CREATE INDEX IF NOT EXISTS idx_sale_items_product_id ON sale_items(product_id);
    CREATE INDEX IF NOT EXISTS idx_expenses_created_at ON expenses(created_at);
    CREATE INDEX IF NOT EXISTS idx_expenses_cashbox_id ON expenses(cashbox_id);
    CREATE INDEX IF NOT EXISTS idx_purchases_supplier_id ON purchases(supplier_id);
    CREATE INDEX IF NOT EXISTS idx_purchases_created_at ON purchases(created_at);
    CREATE INDEX IF NOT EXISTS idx_audit_log_module ON audit_log(module);
    CREATE INDEX IF NOT EXISTS idx_audit_log_created_at ON audit_log(created_at);
    CREATE INDEX IF NOT EXISTS idx_products_category ON products(category);
    CREATE INDEX IF NOT EXISTS idx_clients_name ON clients(name);
    CREATE INDEX IF NOT EXISTS idx_tech_logs_created_at ON tech_logs(created_at);
    CREATE INDEX IF NOT EXISTS idx_tech_logs_level ON tech_logs(level);

    CREATE TABLE IF NOT EXISTS settings (
      key   TEXT PRIMARY KEY,
      value TEXT NOT NULL DEFAULT ''
    );
    INSERT OR IGNORE INTO settings (key, value) VALUES
      ('business_name',          'DELPA'),
      ('business_address',       ''),
      ('business_phone',         ''),
      ('business_cuit',          ''),
      ('business_logo',          ''),
      ('business_instagram',     ''),
      ('business_facebook',      ''),
      ('business_whatsapp',      ''),
      ('business_website',       ''),
      ('business_hours',         ''),
      ('custom_sizes',           '[]'),
      ('custom_categories',      '[]'),
      ('custom_payment_methods', '[]');

    CREATE TABLE IF NOT EXISTS cashbox_movements (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      cashbox_id INTEGER NOT NULL,
      type TEXT NOT NULL,
      concept TEXT NOT NULL,
      amount REAL NOT NULL,
      payment_method TEXT DEFAULT 'Efectivo',
      sale_id INTEGER,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (cashbox_id) REFERENCES cashbox(id),
      FOREIGN KEY (sale_id) REFERENCES sales(id)
    );

    CREATE TABLE IF NOT EXISTS cashbox_history (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      cashboxId INTEGER,
      fechaApertura TEXT, fechaCierre TEXT, turno TEXT,
      cambioInicial REAL DEFAULT 0, efectivoDeclarado REAL DEFAULT 0,
      efectivoEsperado REAL DEFAULT 0, efectivoNeto REAL DEFAULT 0,
      diferencia REAL DEFAULT 0, totalVentas REAL DEFAULT 0,
      cantidadVentas INTEGER DEFAULT 0, efectivo REAL DEFAULT 0,
      tarjeta REAL DEFAULT 0, otros REAL DEFAULT 0,
      gastos REAL DEFAULT 0, transferido REAL DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS orders (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      client_name TEXT NOT NULL,
      client_phone TEXT DEFAULT '',
      items_json TEXT DEFAULT '[]',
      total REAL DEFAULT 0,
      advance REAL DEFAULT 0,
      status TEXT DEFAULT 'pendiente',
      notes TEXT DEFAULT '',
      delivery_date TEXT DEFAULT '',
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );

    CREATE INDEX IF NOT EXISTS idx_cashbox_movements_cashbox ON cashbox_movements(cashbox_id);
    CREATE INDEX IF NOT EXISTS idx_cashbox_history_cierre ON cashbox_history(fechaCierre);
    CREATE INDEX IF NOT EXISTS idx_orders_status ON orders(status);

    CREATE TABLE IF NOT EXISTS sucursales (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      address TEXT DEFAULT '',
      phone TEXT DEFAULT '',
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS stock_transfers (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      product_id INTEGER NOT NULL,
      size TEXT NOT NULL,
      quantity INTEGER NOT NULL,
      from_sucursal_id INTEGER,
      to_sucursal_id INTEGER,
      notes TEXT DEFAULT '',
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (product_id) REFERENCES products(id),
      FOREIGN KEY (from_sucursal_id) REFERENCES sucursales(id),
      FOREIGN KEY (to_sucursal_id) REFERENCES sucursales(id)
    );

    CREATE TABLE IF NOT EXISTS schema_migrations (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      version TEXT NOT NULL UNIQUE,
      applied_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS inventory_sessions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      notes TEXT DEFAULT '',
      status TEXT DEFAULT 'open',
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      closed_at DATETIME
    );

    CREATE TABLE IF NOT EXISTS inventory_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      session_id INTEGER NOT NULL,
      product_id INTEGER,
      product_name TEXT NOT NULL,
      size TEXT NOT NULL,
      system_stock INTEGER DEFAULT 0,
      real_stock INTEGER DEFAULT 0,
      difference INTEGER DEFAULT 0,
      FOREIGN KEY (session_id) REFERENCES inventory_sessions(id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_inventory_items_session ON inventory_items(session_id);

    CREATE TABLE IF NOT EXISTS sale_payments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      sale_id INTEGER NOT NULL,
      payment_method TEXT NOT NULL,
      amount REAL NOT NULL,
      installments INTEGER DEFAULT 1,
      surcharge_rate REAL DEFAULT 0,
      surcharge_amount REAL DEFAULT 0,
      final_amount REAL NOT NULL,
      FOREIGN KEY (sale_id) REFERENCES sales(id) ON DELETE CASCADE
    );
    CREATE INDEX IF NOT EXISTS idx_sale_payments_sale ON sale_payments(sale_id);

    CREATE TABLE IF NOT EXISTS tn_product_map (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      local_product_id INTEGER NOT NULL,
      tn_product_id INTEGER NOT NULL,
      UNIQUE(local_product_id),
      FOREIGN KEY (local_product_id) REFERENCES products(id) ON DELETE CASCADE
    );
    CREATE TABLE IF NOT EXISTS tn_variant_map (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      local_product_id INTEGER NOT NULL,
      size TEXT NOT NULL,
      tn_variant_id INTEGER NOT NULL,
      tn_product_id INTEGER NOT NULL,
      UNIQUE(local_product_id, size)
    );

    CREATE TABLE IF NOT EXISTS client_points_log (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      client_id INTEGER NOT NULL,
      type TEXT NOT NULL,
      amount INTEGER NOT NULL,
      sale_id INTEGER,
      notes TEXT DEFAULT '',
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (client_id) REFERENCES clients(id) ON DELETE CASCADE
    );
    CREATE INDEX IF NOT EXISTS idx_points_log_client ON client_points_log(client_id);

    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      username TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'vendedor',
      active INTEGER DEFAULT 1,
      seller_name TEXT DEFAULT '',
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );
  `)

  // New tables added as CREATE IF NOT EXISTS (idempotent)
  db.exec(`
    CREATE TABLE IF NOT EXISTS change_tickets (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      number TEXT NOT NULL UNIQUE,
      sale_id INTEGER,
      product_id INTEGER,
      product_name TEXT DEFAULT '',
      size TEXT DEFAULT '',
      color TEXT DEFAULT '',
      issued_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      expires_at DATETIME,
      status TEXT NOT NULL DEFAULT 'active',
      used_at DATETIME,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );
    CREATE INDEX IF NOT EXISTS idx_change_tickets_number ON change_tickets(number);
    CREATE INDEX IF NOT EXISTS idx_change_tickets_sale ON change_tickets(sale_id);

    CREATE TABLE IF NOT EXISTS product_exchanges (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      client_id INTEGER,
      client_name TEXT DEFAULT '',
      returned_product_id INTEGER,
      returned_product_name TEXT DEFAULT '',
      returned_size TEXT DEFAULT '',
      returned_qty INTEGER DEFAULT 1,
      returned_price REAL DEFAULT 0,
      new_product_id INTEGER,
      new_product_name TEXT DEFAULT '',
      new_size TEXT DEFAULT '',
      new_qty INTEGER DEFAULT 1,
      new_price REAL DEFAULT 0,
      difference REAL DEFAULT 0,
      resolution TEXT DEFAULT 'paid',
      notes TEXT DEFAULT '',
      seller_name TEXT DEFAULT '',
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (client_id) REFERENCES clients(id),
      FOREIGN KEY (returned_product_id) REFERENCES products(id),
      FOREIGN KEY (new_product_id) REFERENCES products(id)
    );

    CREATE TABLE IF NOT EXISTS product_returns (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      original_sale_id INTEGER,
      client_id INTEGER,
      client_name TEXT DEFAULT '',
      reason TEXT DEFAULT '',
      total REAL DEFAULT 0,
      resolution TEXT DEFAULT 'cash',
      items_json TEXT DEFAULT '[]',
      notes TEXT DEFAULT '',
      seller_name TEXT DEFAULT '',
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (original_sale_id) REFERENCES sales(id),
      FOREIGN KEY (client_id) REFERENCES clients(id)
    );

    CREATE TABLE IF NOT EXISTS senas (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      client_id INTEGER,
      client_name TEXT NOT NULL,
      client_phone TEXT DEFAULT '',
      product_id INTEGER,
      product_name TEXT NOT NULL,
      size TEXT DEFAULT '',
      color TEXT DEFAULT '',
      total_price REAL DEFAULT 0,
      advance_amount REAL DEFAULT 0,
      remaining REAL DEFAULT 0,
      deadline TEXT DEFAULT '',
      status TEXT DEFAULT 'pendiente',
      notes TEXT DEFAULT '',
      sale_id INTEGER,
      refunded INTEGER DEFAULT 0,
      seller_name TEXT DEFAULT '',
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (client_id) REFERENCES clients(id),
      FOREIGN KEY (product_id) REFERENCES products(id),
      FOREIGN KEY (sale_id) REFERENCES sales(id)
    );
    CREATE INDEX IF NOT EXISTS idx_senas_status ON senas(status);
    CREATE INDEX IF NOT EXISTS idx_senas_deadline ON senas(deadline);

    -- Créditos personales (planes de cuotas). Spec: creditos → credits, cuotas → credit_installments.
    CREATE TABLE IF NOT EXISTS credits (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      client_id INTEGER NOT NULL,
      sale_id INTEGER,
      total_amount REAL NOT NULL,
      installments_count INTEGER NOT NULL,
      installment_amount REAL NOT NULL,
      late_interest_rate REAL NOT NULL DEFAULT 0,   -- % mensual sobre cuota vencida
      start_date TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'activo',         -- activo | cancelado | completado
      notes TEXT,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (client_id) REFERENCES clients(id),
      FOREIGN KEY (sale_id) REFERENCES sales(id)
    );
    CREATE TABLE IF NOT EXISTS credit_installments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      credit_id INTEGER NOT NULL,
      number INTEGER NOT NULL,
      original_amount REAL NOT NULL,
      interest_amount REAL NOT NULL DEFAULT 0,
      total_amount REAL NOT NULL,
      due_date TEXT NOT NULL,
      paid_date TEXT,
      status TEXT NOT NULL DEFAULT 'pendiente',       -- pendiente | pagada | vencida
      payment_method TEXT,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (credit_id) REFERENCES credits(id) ON DELETE CASCADE
    );
    CREATE INDEX IF NOT EXISTS idx_credits_client ON credits(client_id);
    CREATE INDEX IF NOT EXISTS idx_credits_status ON credits(status);
    CREATE INDEX IF NOT EXISTS idx_credit_inst_credit ON credit_installments(credit_id);
    CREATE INDEX IF NOT EXISTS idx_credit_inst_status ON credit_installments(status);
    CREATE INDEX IF NOT EXISTS idx_credit_inst_due ON credit_installments(due_date);
    CREATE INDEX IF NOT EXISTS idx_exchanges_created ON product_exchanges(created_at);
    CREATE INDEX IF NOT EXISTS idx_returns_created ON product_returns(created_at);

    CREATE TABLE IF NOT EXISTS sellers (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL UNIQUE,
      commission_rate REAL DEFAULT 0,
      active INTEGER DEFAULT 1,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS stock_entries (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      supplier_id INTEGER,
      supplier_name TEXT DEFAULT '',
      date TEXT NOT NULL,
      notes TEXT DEFAULT '',
      total REAL DEFAULT 0,
      items_json TEXT DEFAULT '[]',
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS remitos (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      number TEXT NOT NULL UNIQUE,
      type TEXT NOT NULL DEFAULT 'venta',
      recipient TEXT DEFAULT '',
      address TEXT DEFAULT '',
      items_json TEXT DEFAULT '[]',
      notes TEXT DEFAULT '',
      status TEXT DEFAULT 'pendiente',
      origin_sucursal_id INTEGER,
      dest_sucursal_id INTEGER,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      delivered_at DATETIME
    );

    CREATE TABLE IF NOT EXISTS stock_egresos (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      number TEXT UNIQUE NOT NULL,
      supplier_id INTEGER,
      supplier_name TEXT DEFAULT '',
      date TEXT NOT NULL,
      reason TEXT DEFAULT '',
      notes TEXT DEFAULT '',
      total_amount REAL DEFAULT 0,
      total_units INTEGER DEFAULT 0,
      status TEXT DEFAULT 'pending' CHECK(status IN ('pending','sent','confirmed')),
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TABLE IF NOT EXISTS stock_egreso_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      egreso_id INTEGER NOT NULL REFERENCES stock_egresos(id) ON DELETE CASCADE,
      product_id INTEGER,
      product_name TEXT DEFAULT '',
      size TEXT DEFAULT '',
      color TEXT DEFAULT '',
      quantity INTEGER NOT NULL DEFAULT 1,
      cost_price REAL DEFAULT 0,
      subtotal REAL DEFAULT 0,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );
    CREATE INDEX IF NOT EXISTS idx_egreso_items_egreso ON stock_egreso_items(egreso_id);

    CREATE TABLE IF NOT EXISTS fixed_costs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      amount REAL NOT NULL DEFAULT 0,
      category TEXT DEFAULT 'General',
      active INTEGER DEFAULT 1,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS waitlist (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      client_name TEXT NOT NULL,
      client_phone TEXT DEFAULT '',
      product_id INTEGER,
      product_name TEXT NOT NULL,
      size TEXT DEFAULT '',
      color TEXT DEFAULT '',
      estimated_date TEXT DEFAULT '',
      notes TEXT DEFAULT '',
      status TEXT DEFAULT 'waiting',
      notified INTEGER DEFAULT 0,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );
    CREATE INDEX IF NOT EXISTS idx_waitlist_status ON waitlist(status);

    CREATE TABLE IF NOT EXISTS fiscal_comprobantes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      tipo_cbte INTEGER NOT NULL,
      pto_vta INTEGER NOT NULL,
      nro_cbte INTEGER NOT NULL,
      fecha TEXT NOT NULL,
      cuit_receptor TEXT DEFAULT '',
      imp_neto REAL DEFAULT 0,
      imp_iva REAL DEFAULT 0,
      imp_total REAL DEFAULT 0,
      cae TEXT DEFAULT '',
      cae_fch_vto TEXT DEFAULT '',
      fuente TEXT DEFAULT 'afip',
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      UNIQUE(tipo_cbte, pto_vta, nro_cbte)
    );
    CREATE INDEX IF NOT EXISTS idx_fiscal_fecha ON fiscal_comprobantes(fecha);

    CREATE TABLE IF NOT EXISTS price_history (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      product_id INTEGER NOT NULL,
      product_name TEXT DEFAULT '',
      old_price REAL NOT NULL,
      new_price REAL NOT NULL,
      changed_by TEXT DEFAULT 'sistema',
      changed_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE CASCADE
    );
    CREATE INDEX IF NOT EXISTS idx_price_history_product ON price_history(product_id);
    CREATE INDEX IF NOT EXISTS idx_price_history_date ON price_history(changed_at);

    CREATE TABLE IF NOT EXISTS supplier_orders (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      order_number TEXT NOT NULL UNIQUE,
      supplier_id INTEGER,
      supplier_name TEXT DEFAULT '',
      supplier_email TEXT DEFAULT '',
      supplier_phone TEXT DEFAULT '',
      status TEXT DEFAULT 'draft',
      notes TEXT DEFAULT '',
      total REAL DEFAULT 0,
      items_json TEXT DEFAULT '[]',
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (supplier_id) REFERENCES suppliers(id) ON DELETE SET NULL
    );
    CREATE INDEX IF NOT EXISTS idx_supplier_orders_supplier ON supplier_orders(supplier_id);
    CREATE INDEX IF NOT EXISTS idx_supplier_orders_status ON supplier_orders(status);
  `)

  // v2.x new features: vouchers, consignment
  db.exec(`
    CREATE TABLE IF NOT EXISTS vouchers (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      code TEXT UNIQUE NOT NULL,
      type TEXT NOT NULL,
      value REAL NOT NULL,
      client_id INTEGER,
      client_name TEXT DEFAULT '',
      expires_at TEXT DEFAULT '',
      conditions TEXT DEFAULT '',
      used INTEGER DEFAULT 0,
      used_at DATETIME,
      sale_id INTEGER,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );
    CREATE INDEX IF NOT EXISTS idx_vouchers_code ON vouchers(code);
    CREATE INDEX IF NOT EXISTS idx_vouchers_used ON vouchers(used);

    CREATE TABLE IF NOT EXISTS consignment_products (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      product_id INTEGER NOT NULL UNIQUE,
      supplier_id INTEGER NOT NULL,
      cost_per_unit REAL NOT NULL,
      active INTEGER DEFAULT 1,
      notes TEXT DEFAULT '',
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE CASCADE,
      FOREIGN KEY (supplier_id) REFERENCES suppliers(id)
    );

    CREATE TABLE IF NOT EXISTS consignment_sales (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      sale_id INTEGER,
      product_id INTEGER NOT NULL,
      product_name TEXT NOT NULL,
      size TEXT NOT NULL,
      quantity INTEGER NOT NULL,
      cost_per_unit REAL NOT NULL,
      total_cost REAL NOT NULL,
      supplier_id INTEGER NOT NULL,
      supplier_name TEXT DEFAULT '',
      liquidated INTEGER DEFAULT 0,
      liquidation_id INTEGER,
      sold_at DATETIME NOT NULL,
      FOREIGN KEY (sale_id) REFERENCES sales(id),
      FOREIGN KEY (product_id) REFERENCES products(id)
    );
    CREATE INDEX IF NOT EXISTS idx_consignment_sales_supplier ON consignment_sales(supplier_id);
    CREATE INDEX IF NOT EXISTS idx_consignment_sales_liq ON consignment_sales(liquidated);

    CREATE TABLE IF NOT EXISTS consignment_liquidations (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      number TEXT NOT NULL,
      supplier_id INTEGER NOT NULL,
      supplier_name TEXT DEFAULT '',
      total_amount REAL NOT NULL,
      total_units INTEGER DEFAULT 0,
      notes TEXT DEFAULT '',
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (supplier_id) REFERENCES suppliers(id)
    );
  `)

  // Caja Grande (Caja Mayor) — caja central acumulativa que nunca se resetea.
  db.exec(`
    CREATE TABLE IF NOT EXISTS main_cashbox (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      balance REAL NOT NULL DEFAULT 0,
      last_updated DATETIME DEFAULT CURRENT_TIMESTAMP
    );
    INSERT OR IGNORE INTO main_cashbox (id, balance) VALUES (1, 0);

    CREATE TABLE IF NOT EXISTS main_cashbox_movements (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      type TEXT NOT NULL,                 -- 'ingreso' | 'egreso'
      category TEXT DEFAULT '',
      amount REAL NOT NULL,
      description TEXT DEFAULT '',
      source TEXT DEFAULT 'manual',       -- 'manual' | 'caja_chica'
      cashbox_id INTEGER,                 -- referencia a la caja chica (si aplica)
      created_by TEXT DEFAULT '',
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (cashbox_id) REFERENCES cashbox(id)
    );
    CREATE INDEX IF NOT EXISTS idx_main_cb_mov_created ON main_cashbox_movements(created_at);
    CREATE INDEX IF NOT EXISTS idx_main_cb_mov_type ON main_cashbox_movements(type);

    CREATE TABLE IF NOT EXISTS main_cashbox_audits (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      expected_balance REAL NOT NULL DEFAULT 0,
      counted_amount REAL NOT NULL DEFAULT 0,
      difference REAL NOT NULL DEFAULT 0,
      notes TEXT DEFAULT '',
      created_by TEXT DEFAULT '',
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );
    CREATE INDEX IF NOT EXISTS idx_main_cb_audit_created ON main_cashbox_audits(created_at);

    CREATE TABLE IF NOT EXISTS main_cashbox_openings (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      opened_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      closed_at DATETIME,
      opening_balance_expected REAL NOT NULL DEFAULT 0,
      opening_balance_real REAL NOT NULL DEFAULT 0,
      closing_balance_expected REAL,
      closing_balance_real REAL,
      opening_difference REAL NOT NULL DEFAULT 0,
      closing_difference REAL,
      notes TEXT DEFAULT '',
      status TEXT NOT NULL DEFAULT 'open',   -- 'open' | 'closed'
      opened_by TEXT DEFAULT '',
      closed_by TEXT DEFAULT ''
    );
    CREATE INDEX IF NOT EXISTS idx_main_cb_open_status ON main_cashbox_openings(status);

    CREATE TABLE IF NOT EXISTS saved_reports (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      kind TEXT NOT NULL,                 -- 'week' | 'month'
      period_start TEXT NOT NULL,
      period_end TEXT NOT NULL,
      period_label TEXT DEFAULT '',
      title TEXT DEFAULT '',
      html TEXT DEFAULT '',
      data_json TEXT DEFAULT '{}',
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      sent_at DATETIME DEFAULT NULL,
      sent_to TEXT DEFAULT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_saved_reports_kind ON saved_reports(kind, created_at DESC);
  `)

  // ─── Historial de movimientos de mercadería (v1.46.0) ──────────────────────
  // stock_movements: una fila por cada cambio de stock (la escribe un trigger).
  // stock_ctx (fila única id=1): contexto del cambio actual que setea la operación.
  // Los triggers se recrean en cada arranque (DROP+CREATE) para poder evolucionar.
  db.exec(`
    CREATE TABLE IF NOT EXISTS stock_movements (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      tipo TEXT NOT NULL DEFAULT 'ajuste',   -- venta | cambio | devolucion | ajuste | ingreso | egreso | alta | seña | ...
      product_id INTEGER,
      product_name TEXT DEFAULT '',          -- snapshot del nombre (sobrevive a borrados/renombres)
      size TEXT DEFAULT '',
      color TEXT DEFAULT '',
      cantidad INTEGER NOT NULL,             -- negativo = salida, positivo = entrada
      stock_anterior INTEGER NOT NULL,
      stock_nuevo INTEGER NOT NULL,
      referencia_id INTEGER,                 -- id del comprobante (venta, cambio, egreso, …)
      referencia_tipo TEXT,                  -- 'sale' | 'exchange' | 'stock_egreso' | 'inventory' | …
      usuario TEXT,
      detalle TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_stock_mov_created ON stock_movements(created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_stock_mov_product ON stock_movements(product_id);
    CREATE INDEX IF NOT EXISTS idx_stock_mov_tipo    ON stock_movements(tipo);

    CREATE TABLE IF NOT EXISTS stock_ctx (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      tipo TEXT DEFAULT 'ajuste',
      referencia_id INTEGER,
      referencia_tipo TEXT,
      usuario TEXT,
      detalle TEXT,
      suppress INTEGER DEFAULT 0            -- 1 = no registrar (reestructuras internas)
    );
    INSERT OR IGNORE INTO stock_ctx (id, tipo, suppress) VALUES (1, 'ajuste', 0);

    DROP TRIGGER IF EXISTS trg_stock_mov_update;
    CREATE TRIGGER trg_stock_mov_update
    AFTER UPDATE OF stock ON product_sizes
    FOR EACH ROW
    WHEN NEW.stock <> OLD.stock
      AND COALESCE((SELECT suppress FROM stock_ctx WHERE id = 1), 0) = 0
    BEGIN
      INSERT INTO stock_movements
        (tipo, product_id, product_name, size, color, cantidad, stock_anterior, stock_nuevo, referencia_id, referencia_tipo, usuario, detalle)
      VALUES (
        COALESCE((SELECT tipo FROM stock_ctx WHERE id = 1), 'ajuste'),
        NEW.product_id,
        COALESCE((SELECT name  FROM products WHERE id = NEW.product_id), ''),
        NEW.size,
        COALESCE((SELECT color FROM products WHERE id = NEW.product_id), ''),
        NEW.stock - OLD.stock,
        OLD.stock,
        NEW.stock,
        (SELECT referencia_id   FROM stock_ctx WHERE id = 1),
        (SELECT referencia_tipo FROM stock_ctx WHERE id = 1),
        (SELECT usuario         FROM stock_ctx WHERE id = 1),
        (SELECT detalle         FROM stock_ctx WHERE id = 1)
      );
    END;

    DROP TRIGGER IF EXISTS trg_stock_mov_insert;
    CREATE TRIGGER trg_stock_mov_insert
    AFTER INSERT ON product_sizes
    FOR EACH ROW
    WHEN NEW.stock <> 0
      AND COALESCE((SELECT suppress FROM stock_ctx WHERE id = 1), 0) = 0
    BEGIN
      INSERT INTO stock_movements
        (tipo, product_id, product_name, size, color, cantidad, stock_anterior, stock_nuevo, referencia_id, referencia_tipo, usuario, detalle)
      VALUES (
        COALESCE(NULLIF((SELECT tipo FROM stock_ctx WHERE id = 1), 'ajuste'), 'alta'),
        NEW.product_id,
        COALESCE((SELECT name  FROM products WHERE id = NEW.product_id), ''),
        NEW.size,
        COALESCE((SELECT color FROM products WHERE id = NEW.product_id), ''),
        NEW.stock,
        0,
        NEW.stock,
        (SELECT referencia_id   FROM stock_ctx WHERE id = 1),
        (SELECT referencia_tipo FROM stock_ctx WHERE id = 1),
        (SELECT usuario         FROM stock_ctx WHERE id = 1),
        (SELECT detalle         FROM stock_ctx WHERE id = 1)
      );
    END;
  `)

  // ─── Promociones (v1.48.0) ──────────────────────────────────────────────────
  db.exec(`
    CREATE TABLE IF NOT EXISTS promotions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      type TEXT NOT NULL,                 -- '2x1' | 'nxm' | 'price_bundle' | 'qty_discount' | 'combo'
      config TEXT NOT NULL,               -- JSON con parámetros según tipo
      applies_to TEXT DEFAULT 'all',      -- 'all' | 'category' | 'product'
      applies_value TEXT,                 -- categoría o product_id según applies_to
      active INTEGER DEFAULT 1,
      starts_at TEXT,
      ends_at TEXT,
      created_at TEXT DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS idx_promotions_active ON promotions(active);
  `)

  const migrations = [
    // Promociones aplicadas a una venta (v1.48.0)
    "ALTER TABLE sales ADD COLUMN promo_discount REAL DEFAULT 0",
    "ALTER TABLE sales ADD COLUMN promo_applied TEXT DEFAULT ''",
    // Unidad de medida del producto (rubros almacén/ferretería) (v1.48.0)
    "ALTER TABLE products ADD COLUMN unit_measure TEXT DEFAULT ''",
    "ALTER TABLE clients ADD COLUMN points INTEGER DEFAULT 0",
    "ALTER TABLE sales ADD COLUMN installments INTEGER DEFAULT 1",
    "ALTER TABLE sales ADD COLUMN surcharge_rate REAL DEFAULT 0",
    "ALTER TABLE sales ADD COLUMN voucher_type TEXT DEFAULT 'ticket'",
    "ALTER TABLE sales ADD COLUMN seller_name TEXT DEFAULT ''",
    "ALTER TABLE clients ADD COLUMN birth_date TEXT DEFAULT ''",
    "ALTER TABLE clients ADD COLUMN city TEXT DEFAULT ''",
    "ALTER TABLE clients ADD COLUMN province TEXT DEFAULT ''",
    "ALTER TABLE clients ADD COLUMN total_spent REAL DEFAULT 0",
    "ALTER TABLE clients ADD COLUMN purchase_count INTEGER DEFAULT 0",
    "ALTER TABLE clients ADD COLUMN last_purchase TEXT DEFAULT ''",
    // v1.3.0 migrations
    "ALTER TABLE sales ADD COLUMN sale_number TEXT DEFAULT ''",
    "ALTER TABLE sales ADD COLUMN void_reason TEXT DEFAULT ''",
    "ALTER TABLE sales ADD COLUMN sucursal_id INTEGER DEFAULT NULL",
    "ALTER TABLE cashbox ADD COLUMN payment_counts_json TEXT DEFAULT '{}'",
    // v1.4.0 AFIP migrations
    "ALTER TABLE sales ADD COLUMN cae TEXT DEFAULT ''",
    "ALTER TABLE sales ADD COLUMN cae_fch_vto TEXT DEFAULT ''",
    "ALTER TABLE sales ADD COLUMN tipo_cbte INTEGER DEFAULT 0",
    "ALTER TABLE sales ADD COLUMN cbte_nro INTEGER DEFAULT 0",
    "ALTER TABLE sales ADD COLUMN pto_venta INTEGER DEFAULT 0",
    "ALTER TABLE sales ADD COLUMN doc_tipo INTEGER DEFAULT 99",
    "ALTER TABLE sales ADD COLUMN doc_nro TEXT DEFAULT '0'",
    "ALTER TABLE invoices ADD COLUMN cae TEXT DEFAULT ''",
    "ALTER TABLE invoices ADD COLUMN cae_fch_vto TEXT DEFAULT ''",
    "ALTER TABLE invoices ADD COLUMN tipo_cbte INTEGER DEFAULT 0",
    "ALTER TABLE invoices ADD COLUMN cbte_nro INTEGER DEFAULT 0",
    "ALTER TABLE invoices ADD COLUMN pto_venta INTEGER DEFAULT 0",
    // v2.0 — TN sync toggle + color variants
    "ALTER TABLE products ADD COLUMN tn_sync INTEGER DEFAULT 1",
    "ALTER TABLE products ADD COLUMN parent_product_id INTEGER DEFAULT NULL",
    "ALTER TABLE products ADD COLUMN is_variant INTEGER DEFAULT 0",
    // v2.1 — Mercado Pago QR
    "ALTER TABLE sales ADD COLUMN mp_payment_id TEXT DEFAULT ''",
    // v2.2 — EAN-13 per size
    "ALTER TABLE product_sizes ADD COLUMN size_barcode TEXT DEFAULT NULL",
    // v3.3 — Fondo de caja (cambio inicial del día anterior)
    "ALTER TABLE cashbox ADD COLUMN cambioInicial REAL DEFAULT 0",
  ]
  for (const sql of migrations) { try { db.exec(sql) } catch {} }

  // Índice de variantes de color — va DESPUÉS de las migraciones porque
  // parent_product_id / is_variant se agregan como columnas ahí arriba.
  try {
    db.exec('CREATE INDEX IF NOT EXISTS idx_products_variant ON products(parent_product_id, is_variant)')
  } catch {}

  // Set sensible defaults for category_size_groups; always merge known categories
  try {
    const DEFAULTS = {
      Jeans: 'numeric', Pantalones: 'numeric',
      Camisas: 'clothing', Remeras: 'clothing', Buzos: 'clothing',
      Camperas: 'clothing', Shorts: 'clothing', 'Ropa interior': 'clothing',
      Calzado: 'shoe',
    }
    const csg = db.prepare("SELECT value FROM settings WHERE key='category_size_groups'").get()
    let current = {}
    try { if (csg?.value) current = JSON.parse(csg.value) } catch {}
    const merged = { ...DEFAULTS, ...current }
    db.prepare("INSERT OR REPLACE INTO settings (key,value) VALUES ('category_size_groups',?)").run(JSON.stringify(merged))
  } catch {}

  const newSettings = [
    ['email_smtp',             'smtp.gmail.com'],
    ['email_port',             '587'],
    ['email_user',             ''],
    ['email_from',             ''],
    ['email_pass',             ''],
    ['email_to',               ''],
    ['sellers',                '[]'],
    ['birthday_message',       'Feliz cumple [nombre]! 🎁 Pasate por el local, te tenemos un regalo especial 🎉'],
    ['sale_seq',               '0'],
    ['current_sucursal_id',    ''],
    ['current_sucursal_name',  ''],
    ['afip_env',               'testing'],
    ['afip_punto_venta',       '1'],
    ['afip_cond_fiscal',       'RI'],
    ['category_size_groups',   '{}'],
    ['theme',                  'dark'],
    ['tn_access_token',        ''],
    ['tn_store_id',            ''],
    ['tn_store_url',           ''],
    ['tn_connected_at',        ''],
    ['tn_last_sync',           ''],
    ['points_enabled',         '0'],
    ['points_per_pesos',       '1000'],
    ['point_value',            '100'],
    ['points_min_redeem',      '5'],
    ['points_expiry_days',     '180'],
    ['change_ticket_days',     '30'],
    ['change_ticket_seq',      '0'],
    ['keep_session_active',    '1'],
    ['session_timeout_minutes','480'],
    ['active_session_user',    ''],
    ['license_installed_at',   ''],
    ['license_code',           ''],
    ['license_expiry',         ''],
    ['license_expiry_notified',''],
    ['mp_sandbox',           '0'],
    ['mp_access_token',      ''],
    ['mp_user_id',           '3429544372'],
    ['mp_store_id',          ''],
    ['mp_store_external_id', ''],
    ['mp_pos_id',            '132581975'],
    ['mp_pos_external_id',   'petalogestion'],
    ['mp_pos_name',          'Caja 1'],
    ['mp_qr_data',           ''],
    ['mp_qr_image',          ''],
    ['mp_qr_pdf',            ''],
    ['barcode_scanner',     '0'],
    ['wizard_completed',    '0'],
    ['monthly_goal',        '0'],
    ['sena_seq',            '0'],
    ['barcode_migration_done', '0'],
    ['email_contador',         ''],
    ['cashbox_shifts',         '["Mañana","Tarde"]'],
    ['fondo_caja_enabled',     '0'],
    ['share_stock_online',    '0'],
    ['stock_access_pin',      ''],
    ['stock_public_file_id',  ''],
    // Red de locales (multi-nodo por CUIT) — Fase 1
    ['branch_type',          ''],      // 'sucursal' | 'deposito' | 'ambos'
    ['branch_name',          ''],      // nombre de este nodo (fallback: business_name)
    ['branch_share_stock',   '1'],     // '1' = sube su stock a la red
    ['network_last_sync',    ''],      // ISO de la última subida de stock a la red
    ['surcharges_json',  JSON.stringify({
      'Tarjeta Débito': 0,
      'Tarjeta Crédito 1 cuota': 0,
      'Tarjeta Crédito 3 cuotas': 10,
      'Tarjeta Crédito 6 cuotas': 18,
      'Tarjeta Crédito 12 cuotas': 30,
      'Tarjeta Crédito 18 cuotas': 45,
      'Tarjeta Crédito 24 cuotas': 60,
    })],
  ]
  const insSet = db.prepare('INSERT OR IGNORE INTO settings (key,value) VALUES (?,?)')
  for (const [k, v] of newSettings) insSet.run(k, v)

  // Corrective migration: fix stale MP defaults from older builds
  try {
    db.prepare("UPDATE settings SET value='petalogestion' WHERE key='mp_pos_external_id' AND value IN ('DELPACAJA1','DELPA1','')").run()
    db.prepare("UPDATE settings SET value='132581975'   WHERE key='mp_pos_id'           AND value=''").run()
    db.prepare("UPDATE settings SET value='3429544372'  WHERE key='mp_user_id'           AND value=''").run()
  } catch {}

  // Robust column migrations (idempotent — safe to re-run every startup)
  addColumnIfMissing(db, 'product_sizes', 'size_barcode',      'TEXT DEFAULT NULL')
  addColumnIfMissing(db, 'product_sizes', 'tn_last_synced',    'DATETIME DEFAULT NULL')
  addColumnIfMissing(db, 'product_sizes', 'stock_modified_at', 'DATETIME DEFAULT NULL')
  addColumnIfMissing(db, 'cashbox', 'shift',             "TEXT DEFAULT ''")
  addColumnIfMissing(db, 'cashbox_history', 'cashboxId',   'INTEGER')
  addColumnIfMissing(db, 'cashbox_history', 'gastos',      'REAL DEFAULT 0')
  addColumnIfMissing(db, 'cashbox_history', 'transferido', 'REAL DEFAULT 0')
  addColumnIfMissing(db, 'sales',   'voucher_code',      "TEXT DEFAULT ''")
  addColumnIfMissing(db, 'sales',   'voucher_discount',  'REAL DEFAULT 0')
  addColumnIfMissing(db, 'sales',   'amount_received',   'REAL DEFAULT 0')
  addColumnIfMissing(db, 'sales',   'change_given',      'REAL DEFAULT 0')
  addColumnIfMissing(db, 'sales',   'discount_type',     "TEXT DEFAULT 'amount'")
  addColumnIfMissing(db, 'sales',   'discount_value',    'REAL DEFAULT 0')
  addColumnIfMissing(db, 'sales',   'subtotal_sin_recargo', 'REAL DEFAULT 0')
  addColumnIfMissing(db, 'clients', 'points_expires_at', 'TEXT DEFAULT NULL')
  // Medio de pago con el que se cobró la seña (antes se asumía siempre efectivo → descuadraba caja)
  addColumnIfMissing(db, 'senas', 'payment_method',  "TEXT DEFAULT 'Efectivo'")
  addColumnIfMissing(db, 'senas', 'amount_received', 'REAL DEFAULT 0')
  addColumnIfMissing(db, 'senas', 'change_given',    'REAL DEFAULT 0')
  addColumnIfMissing(db, 'stock_entries', 'is_consignment', 'INTEGER DEFAULT 0')
  addColumnIfMissing(db, 'clients', 'birth_date',     "TEXT DEFAULT ''")
  addColumnIfMissing(db, 'clients', 'city',           "TEXT DEFAULT ''")
  addColumnIfMissing(db, 'clients', 'province',       "TEXT DEFAULT ''")
  addColumnIfMissing(db, 'clients', 'total_spent',    'REAL DEFAULT 0')
  addColumnIfMissing(db, 'clients', 'purchase_count', 'INTEGER DEFAULT 0')
  addColumnIfMissing(db, 'clients', 'last_purchase',  "TEXT DEFAULT ''")
  addColumnIfMissing(db, 'clients', 'points',         'INTEGER DEFAULT 0')
  addColumnIfMissing(db, 'products', 'supplier_id',   'INTEGER DEFAULT NULL')
  // Código de barras del FABRICANTE (EAN-13/EAN-8/UPC-A que ya trae el producto),
  // separado del código interno DELPA (products.barcode). Permite escanear en caja
  // sin imprimir etiqueta propia. El índice se crea DESPUÉS de la columna (no en el
  // db.exec de createTables) para no romper DBs existentes donde la columna aún no está.
  addColumnIfMissing(db, 'products', 'external_barcode', 'TEXT DEFAULT NULL')
  try { db.exec('CREATE INDEX IF NOT EXISTS idx_products_external_barcode ON products(external_barcode)') } catch (e) { console.error('[DB Migration] índice external_barcode:', e.message) }
  // Listas de precios (v1.41.0): precio mayorista y distribuidor por producto + lista del cliente.
  addColumnIfMissing(db, 'products', 'price_wholesale',   'REAL NOT NULL DEFAULT 0')
  addColumnIfMissing(db, 'products', 'price_distributor', 'REAL NOT NULL DEFAULT 0')
  addColumnIfMissing(db, 'clients',  'price_list',         "TEXT NOT NULL DEFAULT 'publico'")
  addColumnIfMissing(db, 'sales',    'price_list',         "TEXT DEFAULT 'publico'")
  // Precio de lista (v1.45.0): segundo precio por producto (ej. "precio tarjeta / sin descuento").
  // Distinto del tier price_list del cliente. Si es 0 no se ofrece en la venta.
  addColumnIfMissing(db, 'products', 'price_tarjeta',      'REAL NOT NULL DEFAULT 0')
  // Por ítem de venta: qué precio se usó ('normal' = precio del tier / público; 'tarjeta' = precio de lista).
  addColumnIfMissing(db, 'sale_items', 'price_mode',       "TEXT DEFAULT 'normal'")

  // ── Módulos activables/desactivables (v1.45.1) ───────────────────────────────
  // Cada módulo se guarda como settings mod_<key> = '1' (activo) / '0' (inactivo).
  // Semilla idempotente (INSERT OR IGNORE): NO pisa lo que el admin ya haya elegido.
  // Ventas y Productos son núcleo: no tienen flag (siempre activos).
  // En instalaciones existentes, si un módulo opcional YA se está usando arranca
  // activado, para no esconderle al negocio una función que tenía en marcha.
  try {
    const hasRows = (sql) => { try { return !!db.prepare(sql).get() } catch { return false } }
    const tnInUse   = hasRows("SELECT 1 FROM settings WHERE key='tn_access_token' AND value<>'' LIMIT 1")
    const afipInUse = hasRows("SELECT 1 FROM settings WHERE key='afip_cert_cuit' AND value<>'' LIMIT 1")
    const credInUse = hasRows('SELECT 1 FROM credits LIMIT 1')
    const consInUse = hasRows('SELECT 1 FROM consignment_products LIMIT 1')
    let mcInUse = false
    try {
      const Store = require('electron-store')
      const c = new Store({ name: 'multi-caja' }).get('config')
      mcInUse = !!(c && c.mode && c.mode !== 'standalone')
    } catch {}
    const moduleDefaults = [
      ['mod_clientes',     '1'],
      ['mod_caja',         '1'],
      ['mod_caja_grande',  '1'],
      ['mod_proveedores',  '1'],
      ['mod_informes',     '1'],
      ['mod_creditos',     credInUse ? '1' : '0'],
      ['mod_consignacion', consInUse ? '1' : '0'],
      ['mod_tiendanube',   tnInUse   ? '1' : '0'],
      ['mod_multicaja',    mcInUse   ? '1' : '0'],
      ['mod_afip',         afipInUse ? '1' : '0'],
    ]
    const insMod = db.prepare('INSERT OR IGNORE INTO settings (key,value) VALUES (?,?)')
    for (const [k, v] of moduleDefaults) insMod.run(k, v)
  } catch (e) { console.error('[DB Migration] módulos:', e.message) }
  // Talle único / N/A (v1.42.8): productos sin talles (accesorios, bijouterie, etc.).
  // no_sizes=1 → se maneja una sola fila genérica ('Único'), sin grilla de talles.
  addColumnIfMissing(db, 'products', 'no_sizes', 'INTEGER DEFAULT 0')
  // Multi-caja (v1.43.0): número de la caja de origen de la venta (1..N). En instalaciones
  // sin red siempre es 1. Lo setea la caja de origen (ver main/ipc/sales.js + client-mode.js).
  addColumnIfMissing(db, 'sales', 'numero_caja', 'INTEGER DEFAULT 1')
  // Backfill único: marcar como no_sizes=1 los productos legacy que ya tenían
  // una sola fila 'Único' (convención de v1.40.0), para que reconozcan la nueva
  // grilla reducida al editarlos. Guardado por flag para no re-ejecutar.
  try {
    const noSizesBackfill = db.prepare("SELECT value FROM settings WHERE key='no_sizes_backfill_v1428'").get()
    if (!noSizesBackfill) {
      db.exec("UPDATE products SET no_sizes=1 WHERE no_sizes=0 AND id IN (SELECT product_id FROM product_sizes GROUP BY product_id HAVING COUNT(*)=1 AND MAX(size)='Único')")
      db.prepare("INSERT OR REPLACE INTO settings (key, value) VALUES ('no_sizes_backfill_v1428', '1')").run()
    }
  } catch (e) { console.error('[DB Migration] backfill no_sizes:', e.message) }
  // Ganancia real por línea: net_price = precio de venta menos el descuento distribuido
  // proporcionalmente; profit = net_price − costo. NULL = fila vieja pendiente de backfill.
  addColumnIfMissing(db, 'sale_items', 'net_price', 'REAL DEFAULT NULL')
  addColumnIfMissing(db, 'sale_items', 'profit',    'REAL DEFAULT NULL')

  // Tienda Nube: trazabilidad de órdenes importadas para evitar doble importación
  // y doble descuento de stock. tn_order_id = id único de la orden en TN.
  // tn_import_status: 'ok' | 'warning' (faltó stock de algún producto al importar).
  addColumnIfMissing(db, 'orders', 'tn_order_id',      'TEXT DEFAULT NULL')
  addColumnIfMissing(db, 'orders', 'tn_imported_at',   'DATETIME DEFAULT NULL')
  addColumnIfMissing(db, 'orders', 'tn_import_status', "TEXT DEFAULT 'ok'")
  // tn_migration=1 marca órdenes importadas ANTES de v1.32.0 (backfill). tn_order_number
  // guarda el número de orden de TN (lo único que quedó registrado en notes en las viejas),
  // para poder reconocerlas contra la API por número aunque no tengan el id real.
  addColumnIfMissing(db, 'orders', 'tn_migration',     'INTEGER DEFAULT 0')
  addColumnIfMissing(db, 'orders', 'tn_order_number',  'TEXT DEFAULT NULL')
  // Índice único parcial: garantiza que una misma orden de TN no se pueda importar
  // dos veces aunque haya condiciones de carrera entre sync automática y manual.
  try {
    db.exec('CREATE UNIQUE INDEX IF NOT EXISTS idx_orders_tn_order_id ON orders(tn_order_id) WHERE tn_order_id IS NOT NULL')
  } catch (e) {
    console.error('[DB Migration] No se pudo crear idx_orders_tn_order_id:', e.message)
  }

  // Backfill único: órdenes de Tienda Nube importadas antes de v1.32.0 no tienen tn_order_id,
  // así que aparecían como "pendientes" aunque el stock ya se había descontado. No hay columna
  // source/canal: las identificamos por el texto de notes ("Importado de Tienda Nube #<número>").
  // Se marcan como migradas (tn_migration=1) con la fecha de creación como fecha de importación.
  try {
    const migDone = db.prepare("SELECT value FROM settings WHERE key='tn_migration_done'").get()
    if (!migDone || migDone.value !== '1') {
      const legacy = db.prepare(
        "SELECT id, created_at, notes FROM orders WHERE (tn_order_id IS NULL OR tn_order_id='') AND notes LIKE 'Importado de Tienda Nube #%'"
      ).all()
      const upd = db.prepare(
        "UPDATE orders SET tn_order_id=?, tn_order_number=?, tn_imported_at=?, tn_import_status='ok', tn_migration=1 WHERE id=?"
      )
      const runBackfill = db.transaction(() => {
        for (const o of legacy) {
          const m = String(o.notes || '').match(/#(\d+)/)
          const number = m ? m[1] : null
          // tn_order_id 'LEGACY-<id>' evita el NULL y respeta el índice único; el matcheo
          // real de estas órdenes contra la API se hace por tn_order_number.
          upd.run(`LEGACY-${o.id}`, number, o.created_at, o.id)
        }
        db.prepare("INSERT OR REPLACE INTO settings (key,value) VALUES ('tn_migration_done','1')").run()
      })
      runBackfill()
      if (legacy.length) console.log(`[DB Migration] TN backfill: ${legacy.length} órdenes marcadas como migradas`)
    }
  } catch (e) {
    console.error('[DB Migration] Error en backfill de órdenes TN legacy:', e.message)
  }

  // Backfill idempotente de net_price/profit: distribuye el descuento global de cada venta
  // (sales.discount) entre sus items en proporción al importe bruto de cada línea. Se ejecuta
  // solo sobre filas con net_price NULL, así se auto-repara si aparece una fila sin calcular.
  try {
    const pend = db.prepare('SELECT DISTINCT sale_id FROM sale_items WHERE net_price IS NULL').all()
    if (pend.length) {
      const getSale  = db.prepare('SELECT discount FROM sales WHERE id=?')
      const getItems = db.prepare('SELECT id, unit_price, unit_cost, quantity FROM sale_items WHERE sale_id=?')
      const upd      = db.prepare('UPDATE sale_items SET discount=?, net_price=?, profit=? WHERE id=?')
      const backfillNet = db.transaction(() => {
        for (const { sale_id } of pend) {
          const items = getItems.all(sale_id)
          const gross = items.reduce((s, it) => s + (it.unit_price || 0) * (it.quantity || 0), 0)
          const D = getSale.get(sale_id)?.discount || 0
          for (const it of items) {
            const lineGross = (it.unit_price || 0) * (it.quantity || 0)
            const lineDisc  = gross > 0 ? D * lineGross / gross : 0
            const net       = lineGross - lineDisc
            const profit    = net - (it.unit_cost || 0) * (it.quantity || 0)
            upd.run(lineDisc, net, profit, it.id)
          }
        }
      })
      backfillNet()
      console.log(`[DB Migration] Backfill net_price/profit: ${pend.length} ventas recalculadas`)
    }
  } catch (e) {
    console.error('[DB Migration] Error en backfill de net_price/profit:', e.message)
  }

  // One-time backfill: asociar producto → proveedor según el último ingreso de mercadería.
  // Recorre stock_entries de más antiguo a más nuevo, de modo que el proveedor del ingreso
  // más reciente quede como el asignado. consignment_products tiene prioridad (relación directa).
  try {
    const migDone = db.prepare("SELECT value FROM settings WHERE key='supplier_id_backfill_done'").get()
    if (!migDone || migDone.value !== '1') {
      const setSupplier = db.prepare('UPDATE products SET supplier_id=? WHERE id=?')
      const backfill = db.transaction(() => {
        const entries = db.prepare("SELECT supplier_id, items_json FROM stock_entries WHERE supplier_id IS NOT NULL ORDER BY created_at ASC, id ASC").all()
        for (const e of entries) {
          let items = []
          try { items = JSON.parse(e.items_json || '[]') } catch { items = [] }
          for (const it of items) {
            const pid = Number(it.product_id)
            if (pid) setSupplier.run(e.supplier_id, pid)
          }
        }
        // consignment_products: relación directa, prevalece sobre el ingreso
        const cps = db.prepare('SELECT product_id, supplier_id FROM consignment_products WHERE supplier_id IS NOT NULL').all()
        for (const cp of cps) setSupplier.run(cp.supplier_id, cp.product_id)
      })
      backfill()
      db.prepare("INSERT OR REPLACE INTO settings (key,value) VALUES ('supplier_id_backfill_done','1')").run()
      console.log('[DB Migration] Backfill de products.supplier_id completado')
    }
  } catch (e) {
    console.error('[DB Migration] Error en backfill de supplier_id:', e.message)
  }

  // One-time migration: generate size_barcode for all existing sizes that don't have one
  try {
    const migDone = db.prepare("SELECT value FROM settings WHERE key='barcode_migration_done'").get()
    if (!migDone || migDone.value !== '1') {
      const ALPHA = { XS: 80, S: 81, M: 82, L: 83, XL: 84, XXL: 85, XXXL: 86, '4XL': 87, '5XL': 88, Único: 89, UNICO: 89, unico: 89 }
      function sizeToCode(size) {
        const s = String(size).trim()
        if (ALPHA[s] !== undefined) return ALPHA[s]
        const num = parseInt(s, 10)
        if (!isNaN(num) && num >= 0 && num <= 79) return num
        let h = 0; for (const c of s) h = (h * 31 + c.charCodeAt(0)) & 0xff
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
      const pending = db.prepare("SELECT id, product_id, size FROM product_sizes WHERE size_barcode IS NULL OR size_barcode=''").all()
      const upd = db.prepare('UPDATE product_sizes SET size_barcode=? WHERE id=?')
      const migrate = db.transaction(() => {
        for (const row of pending) upd.run(genSizeBarcode(row.product_id, row.size), row.id)
      })
      migrate()
      db.prepare("INSERT OR REPLACE INTO settings (key,value) VALUES ('barcode_migration_done','1')").run()
      if (pending.length > 0) console.log(`[DB Migration] Códigos de barras por talle: ${pending.length} talles actualizados`)
    }
  } catch (e) {
    console.error('[DB Migration] Error en migración de códigos de barras:', e.message)
  }

  // Default admin user (password: admin123)
  const crypto = require('crypto')
  const adminHash = crypto.createHash('sha256').update('admin123').digest('hex')
  db.prepare('INSERT OR IGNORE INTO users (username, password_hash, role, active) VALUES (?,?,?,1)')
    .run('admin', adminHash, 'admin')
}

module.exports = { createTables }
