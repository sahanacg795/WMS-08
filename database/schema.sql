-- ====================================================================
-- Hubballi Grocery WMS - MySQL Schema (Sprint 1 approved design, 4.15)
-- Target: MySQL 8.0+ (also MariaDB 10.6+), InnoDB, utf8mb4.
-- Runs on every backend start; IF NOT EXISTS keeps it idempotent.
--
-- Stock model (Sprint 1 decision "Ledger first"):
--   * every stock change is a row in stock_ledger (immutable)
--   * stock_balance is updated ONLY in the same transaction as its
--     ledger row, by the E2 Transaction engine; never edited directly
--   * products hold master data only - no quantity column
--
-- Ownership: E1 Inventory  -> categories, products, bins, batches, stock_balance,
--                             batch_reservations, suppliers, purchase_orders, po_lines, asns, grns, grn_lines
--            E2 Transaction -> users, stock_ledger
--            E3 Orders      -> customer_orders, order_lines, pick_lists, dispatch_notes, order_returns
--            E4 Audit       -> audit_log, alerts
-- ====================================================================

-- Schema version marker (lets the backend detect an outdated database)
CREATE TABLE IF NOT EXISTS schema_meta (
  meta_key   VARCHAR(50)  NOT NULL PRIMARY KEY,
  meta_value VARCHAR(100) NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- E2: users and roles (RBAC). Six roles from Sprint 1 section 4.11.
CREATE TABLE IF NOT EXISTS users (
  user_id       INT UNSIGNED NOT NULL AUTO_INCREMENT,
  username      VARCHAR(50)  NOT NULL,
  email         VARCHAR(100) NOT NULL,
  password_hash VARCHAR(100) NOT NULL,                -- bcrypt hash, never plain text
  role          ENUM('ADMIN','MANAGER','RECEIVING','WAREHOUSE','ORDER','DISPATCH') NOT NULL,
  full_name     VARCHAR(100),
  is_active     TINYINT(1) NOT NULL DEFAULT 1,
  created_at    DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (user_id),
  UNIQUE KEY uq_users_username (username),
  UNIQUE KEY uq_users_email (email)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- E1: grocery categories
CREATE TABLE IF NOT EXISTS categories (
  category_id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  name        VARCHAR(100) NOT NULL,
  description TEXT,
  PRIMARY KEY (category_id),
  UNIQUE KEY uq_categories_name (name)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- E1: product master data (FR1). No stock quantity here.
CREATE TABLE IF NOT EXISTS products (
  product_id    INT UNSIGNED NOT NULL AUTO_INCREMENT,
  sku           VARCHAR(50)  NOT NULL,
  name          VARCHAR(200) NOT NULL,
  description   TEXT,
  category_id   INT UNSIGNED NULL,
  unit          VARCHAR(20)  NOT NULL DEFAULT 'pcs',
  price         DECIMAL(10,2) NOT NULL DEFAULT 0.00,
  reorder_level INT UNSIGNED NOT NULL DEFAULT 10,
  is_perishable TINYINT(1) NOT NULL DEFAULT 0,
  storage_type  ENUM('AMBIENT','CHILLED','FROZEN') NOT NULL DEFAULT 'AMBIENT',
  created_at    DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at    DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (product_id),
  UNIQUE KEY uq_products_sku (sku),            -- B-tree index backing SKU lookups
  KEY idx_products_category (category_id),
  CONSTRAINT fk_products_category FOREIGN KEY (category_id)
    REFERENCES categories (category_id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- E1: warehouse bins (FR3). One warehouse, many bins.
CREATE TABLE IF NOT EXISTS bins (
  bin_id        INT UNSIGNED NOT NULL AUTO_INCREMENT,
  location_code VARCHAR(30)  NOT NULL,
  zone_name     VARCHAR(100) NOT NULL,
  storage_type  ENUM('AMBIENT','CHILLED','FROZEN') NOT NULL DEFAULT 'AMBIENT',
  capacity      INT UNSIGNED NOT NULL,
  current_fill  INT UNSIGNED NOT NULL DEFAULT 0,   -- maintained by E2 with the ledger
  PRIMARY KEY (bin_id),
  UNIQUE KEY uq_bins_location (location_code),
  CONSTRAINT chk_bins_fill CHECK (current_fill <= capacity)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- E1: batches for FIFO/FEFO (FR4). A batch belongs to one product and is put away in one bin.
CREATE TABLE IF NOT EXISTS batches (
  batch_id         INT UNSIGNED NOT NULL AUTO_INCREMENT,
  product_id       INT UNSIGNED NOT NULL,
  batch_number     VARCHAR(50)  NOT NULL,
  manufacture_date DATE NULL,
  expiry_date      DATE NULL,                     -- NULL = non-expiring
  bin_id           INT UNSIGNED NOT NULL,
  created_at       DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (batch_id),
  UNIQUE KEY uq_batches_product_number (product_id, batch_number),
  KEY idx_batches_expiry (expiry_date),
  CONSTRAINT fk_batches_product FOREIGN KEY (product_id) REFERENCES products (product_id),
  CONSTRAINT fk_batches_bin FOREIGN KEY (bin_id) REFERENCES bins (bin_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- E2: immutable stock ledger (FR2, FR8). Signed quantity: + in, - out.
CREATE TABLE IF NOT EXISTS stock_ledger (
  ledger_id        BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  product_id       INT UNSIGNED NOT NULL,
  bin_id           INT UNSIGNED NOT NULL,
  batch_id         INT UNSIGNED NULL,
  transaction_type ENUM('STOCK_IN','STOCK_OUT','ADJUSTMENT','TRANSFER_OUT','TRANSFER_IN','RETURN') NOT NULL,
  quantity         INT NOT NULL,
  balance_after    INT NOT NULL,                  -- product+bin balance right after this row
  reference_type   VARCHAR(30) NULL,              -- e.g. OPENING, GRN, DISPATCH, MANUAL
  reference_id     VARCHAR(50) NULL,
  reason           VARCHAR(255) NULL,
  idempotency_key  VARCHAR(100) NOT NULL,
  user_id          INT UNSIGNED NOT NULL,
  created_at       DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (ledger_id),
  UNIQUE KEY uq_ledger_idempotency (idempotency_key),
  KEY idx_ledger_product (product_id, created_at),
  KEY idx_ledger_batch (batch_id, bin_id),
  CONSTRAINT fk_ledger_product FOREIGN KEY (product_id) REFERENCES products (product_id),
  CONSTRAINT fk_ledger_bin FOREIGN KEY (bin_id) REFERENCES bins (bin_id),
  CONSTRAINT fk_ledger_batch FOREIGN KEY (batch_id) REFERENCES batches (batch_id),
  CONSTRAINT fk_ledger_user FOREIGN KEY (user_id) REFERENCES users (user_id),
  CONSTRAINT chk_ledger_qty CHECK (quantity <> 0)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- E1-owned balance view, written only by E2 inside the ledger transaction (FR5)
CREATE TABLE IF NOT EXISTS stock_balance (
  product_id    INT UNSIGNED NOT NULL,
  bin_id        INT UNSIGNED NOT NULL,
  available_qty INT NOT NULL DEFAULT 0,
  reserved_qty  INT NOT NULL DEFAULT 0,           -- reserved by E3 orders (Sprint 3)
  updated_at    DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (product_id, bin_id),
  KEY idx_balance_bin (bin_id),
  CONSTRAINT fk_balance_product FOREIGN KEY (product_id) REFERENCES products (product_id),
  CONSTRAINT fk_balance_bin FOREIGN KEY (bin_id) REFERENCES bins (bin_id),
  CONSTRAINT chk_balance_available CHECK (available_qty >= 0),
  CONSTRAINT chk_balance_reserved CHECK (reserved_qty >= 0),
  CONSTRAINT chk_balance_reserved_max CHECK (reserved_qty <= available_qty)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- E1: stock reserved for open pick lists, per batch per bin (written only
-- through the E1 interface by E3 allocation and E2 dispatch). Lets E2 refuse
-- a manual stock-out that would take stock already promised to an order.
CREATE TABLE IF NOT EXISTS batch_reservations (
  batch_id     INT UNSIGNED NOT NULL,
  bin_id       INT UNSIGNED NOT NULL,
  reserved_qty INT NOT NULL DEFAULT 0,
  PRIMARY KEY (batch_id, bin_id),
  CONSTRAINT fk_resv_batch FOREIGN KEY (batch_id) REFERENCES batches (batch_id),
  CONSTRAINT fk_resv_bin FOREIGN KEY (bin_id) REFERENCES bins (bin_id),
  CONSTRAINT chk_resv_qty CHECK (reserved_qty >= 0)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ====================================================================
-- FR6 Receiving (E1): suppliers, purchase orders, ASN, GRN
-- PO states (Sprint 1 4.16): DRAFT -> SENT -> PARTIALLY_RECEIVED -> RECEIVED -> CLOSED
-- ====================================================================
CREATE TABLE IF NOT EXISTS suppliers (
  supplier_id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  name        VARCHAR(150) NOT NULL,
  contact     VARCHAR(150),
  status      ENUM('ACTIVE','INACTIVE','BLOCKED') NOT NULL DEFAULT 'ACTIVE',
  PRIMARY KEY (supplier_id),
  UNIQUE KEY uq_suppliers_name (name)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS purchase_orders (
  po_id       INT UNSIGNED NOT NULL AUTO_INCREMENT,
  supplier_id INT UNSIGNED NOT NULL,
  status      ENUM('DRAFT','SENT','PARTIALLY_RECEIVED','RECEIVED','CLOSED') NOT NULL DEFAULT 'DRAFT',
  notes       VARCHAR(255),
  created_by  INT UNSIGNED NOT NULL,
  created_at  DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at  DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (po_id),
  KEY idx_po_status (status),
  CONSTRAINT fk_po_supplier FOREIGN KEY (supplier_id) REFERENCES suppliers (supplier_id),
  CONSTRAINT fk_po_user FOREIGN KEY (created_by) REFERENCES users (user_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS po_lines (
  line_id      INT UNSIGNED NOT NULL AUTO_INCREMENT,
  po_id        INT UNSIGNED NOT NULL,
  product_id   INT UNSIGNED NOT NULL,
  ordered_qty  INT UNSIGNED NOT NULL,
  received_qty INT UNSIGNED NOT NULL DEFAULT 0,
  rejected_qty INT UNSIGNED NOT NULL DEFAULT 0,
  PRIMARY KEY (line_id),
  UNIQUE KEY uq_po_line_product (po_id, product_id),
  CONSTRAINT fk_pol_po FOREIGN KEY (po_id) REFERENCES purchase_orders (po_id) ON DELETE CASCADE,
  CONSTRAINT fk_pol_product FOREIGN KEY (product_id) REFERENCES products (product_id),
  CONSTRAINT chk_pol_qty CHECK (ordered_qty > 0 AND received_qty <= ordered_qty)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS asns (
  asn_id        INT UNSIGNED NOT NULL AUTO_INCREMENT,
  po_id         INT UNSIGNED NOT NULL,
  expected_date DATE NOT NULL,
  actual_date   DATE NULL,
  status        ENUM('EXPECTED','ARRIVED','RECEIVED') NOT NULL DEFAULT 'EXPECTED',
  created_at    DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (asn_id),
  CONSTRAINT fk_asn_po FOREIGN KEY (po_id) REFERENCES purchase_orders (po_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS grns (
  grn_id            INT UNSIGNED NOT NULL AUTO_INCREMENT,
  asn_id            INT UNSIGNED NOT NULL,
  inspected_by      INT UNSIGNED NOT NULL,
  inspection_result ENUM('ACCEPT','PARTIAL','REJECT') NOT NULL,
  notes             VARCHAR(255),
  created_at        DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (grn_id),
  UNIQUE KEY uq_grn_asn (asn_id),
  CONSTRAINT fk_grn_asn FOREIGN KEY (asn_id) REFERENCES asns (asn_id),
  CONSTRAINT fk_grn_user FOREIGN KEY (inspected_by) REFERENCES users (user_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS grn_lines (
  grn_line_id  INT UNSIGNED NOT NULL AUTO_INCREMENT,
  grn_id       INT UNSIGNED NOT NULL,
  po_line_id   INT UNSIGNED NOT NULL,
  accepted_qty INT UNSIGNED NOT NULL DEFAULT 0,
  rejected_qty INT UNSIGNED NOT NULL DEFAULT 0,
  batch_id     INT UNSIGNED NULL,               -- batch created for the accepted quantity
  ledger_id    BIGINT UNSIGNED NULL,            -- E2 STOCK_IN entry for the accepted quantity
  PRIMARY KEY (grn_line_id),
  CONSTRAINT fk_grnl_grn FOREIGN KEY (grn_id) REFERENCES grns (grn_id),
  CONSTRAINT fk_grnl_pol FOREIGN KEY (po_line_id) REFERENCES po_lines (line_id),
  CONSTRAINT fk_grnl_batch FOREIGN KEY (batch_id) REFERENCES batches (batch_id),
  CONSTRAINT fk_grnl_ledger FOREIGN KEY (ledger_id) REFERENCES stock_ledger (ledger_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ====================================================================
-- E3 Order & Dispatch: customer orders, lines, pick lists, dispatch notes, returns
-- Order states (Sprint 1 4.16): CREATED -> PICKING | PARTIALLY_FULFILLED | BACKORDERED
--   -> PACKED -> DISPATCHED -> RETURNED   (+ CANCELLED, documented addition)
-- ====================================================================
CREATE TABLE IF NOT EXISTS customer_orders (
  order_id      INT UNSIGNED NOT NULL AUTO_INCREMENT,
  customer_ref  VARCHAR(100) NOT NULL,
  priority      TINYINT UNSIGNED NOT NULL DEFAULT 3,      -- 1 (low) .. 5 (urgent)
  delivery_date DATE NULL,
  status        ENUM('CREATED','PICKING','PARTIALLY_FULFILLED','BACKORDERED','PACKED','DISPATCHED','RETURNED','CANCELLED')
                NOT NULL DEFAULT 'CREATED',
  created_by    INT UNSIGNED NOT NULL,
  created_at    DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at    DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (order_id),
  KEY idx_orders_queue (status, priority, created_at),   -- priority queue index
  CONSTRAINT fk_orders_user FOREIGN KEY (created_by) REFERENCES users (user_id),
  CONSTRAINT chk_orders_priority CHECK (priority BETWEEN 1 AND 5)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS order_lines (
  line_id         INT UNSIGNED NOT NULL AUTO_INCREMENT,
  order_id        INT UNSIGNED NOT NULL,
  product_id      INT UNSIGNED NOT NULL,
  requested_qty   INT UNSIGNED NOT NULL,
  allocated_qty   INT UNSIGNED NOT NULL DEFAULT 0,  -- reserved on open pick lists
  fulfilled_qty   INT UNSIGNED NOT NULL DEFAULT 0,  -- dispatched
  backordered_qty INT UNSIGNED NOT NULL DEFAULT 0,
  returned_qty    INT UNSIGNED NOT NULL DEFAULT 0,
  PRIMARY KEY (line_id),
  UNIQUE KEY uq_order_line_product (order_id, product_id),
  CONSTRAINT fk_ol_order FOREIGN KEY (order_id) REFERENCES customer_orders (order_id),
  CONSTRAINT fk_ol_product FOREIGN KEY (product_id) REFERENCES products (product_id),
  CONSTRAINT chk_ol_qty CHECK (requested_qty > 0 AND fulfilled_qty <= requested_qty AND returned_qty <= fulfilled_qty)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS pick_lists (
  pick_id    INT UNSIGNED NOT NULL AUTO_INCREMENT,
  order_id   INT UNSIGNED NOT NULL,
  line_id    INT UNSIGNED NOT NULL,
  product_id INT UNSIGNED NOT NULL,
  bin_id     INT UNSIGNED NOT NULL,
  batch_id   INT UNSIGNED NOT NULL,
  pick_qty   INT UNSIGNED NOT NULL,
  status     ENUM('RESERVED','PICKED','DISPATCHED','RELEASED') NOT NULL DEFAULT 'RESERVED',
  picked_by  INT UNSIGNED NULL,
  picked_at  DATETIME NULL,
  ledger_id  BIGINT UNSIGNED NULL,              -- E2 STOCK_OUT entry once dispatched
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (pick_id),
  KEY idx_pick_order (order_id, status),
  CONSTRAINT fk_pick_order FOREIGN KEY (order_id) REFERENCES customer_orders (order_id),
  CONSTRAINT fk_pick_line FOREIGN KEY (line_id) REFERENCES order_lines (line_id),
  CONSTRAINT fk_pick_batch FOREIGN KEY (batch_id) REFERENCES batches (batch_id),
  CONSTRAINT fk_pick_bin FOREIGN KEY (bin_id) REFERENCES bins (bin_id),
  CONSTRAINT fk_pick_user FOREIGN KEY (picked_by) REFERENCES users (user_id),
  CONSTRAINT fk_pick_ledger FOREIGN KEY (ledger_id) REFERENCES stock_ledger (ledger_id),
  CONSTRAINT chk_pick_qty CHECK (pick_qty > 0)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS dispatch_notes (
  dispatch_id   INT UNSIGNED NOT NULL AUTO_INCREMENT,
  order_id      INT UNSIGNED NOT NULL,
  dispatched_by INT UNSIGNED NOT NULL,
  total_units   INT UNSIGNED NOT NULL,
  dispatched_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (dispatch_id),
  CONSTRAINT fk_dn_order FOREIGN KEY (order_id) REFERENCES customer_orders (order_id),
  CONSTRAINT fk_dn_user FOREIGN KEY (dispatched_by) REFERENCES users (user_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS order_returns (
  return_id   INT UNSIGNED NOT NULL AUTO_INCREMENT,
  order_id    INT UNSIGNED NOT NULL,
  line_id     INT UNSIGNED NOT NULL,
  product_id  INT UNSIGNED NOT NULL,
  batch_id    INT UNSIGNED NOT NULL,
  quantity    INT UNSIGNED NOT NULL,
  reason      VARCHAR(255) NOT NULL,
  disposition ENUM('RESTOCK','SCRAP','HOLD') NOT NULL,
  ledger_id   BIGINT UNSIGNED NULL,              -- E2 RETURN entry when restocked
  created_by  INT UNSIGNED NOT NULL,
  created_at  DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (return_id),
  CONSTRAINT fk_ret_order FOREIGN KEY (order_id) REFERENCES customer_orders (order_id),
  CONSTRAINT fk_ret_line FOREIGN KEY (line_id) REFERENCES order_lines (line_id),
  CONSTRAINT fk_ret_batch FOREIGN KEY (batch_id) REFERENCES batches (batch_id),
  CONSTRAINT fk_ret_user FOREIGN KEY (created_by) REFERENCES users (user_id),
  CONSTRAINT fk_ret_ledger FOREIGN KEY (ledger_id) REFERENCES stock_ledger (ledger_id),
  CONSTRAINT chk_ret_qty CHECK (quantity > 0)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ====================================================================
-- E4 Audit, Reporting & Traceability
-- audit_log is append-only: UPDATE and DELETE are refused by triggers
-- (database/audit_triggers.sql). correlation_id links every row written
-- by one API request across engines.
-- ====================================================================
CREATE TABLE IF NOT EXISTS audit_log (
  log_id         BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  engine         ENUM('E1','E2','E3','E4') NOT NULL,
  entity_type    VARCHAR(40) NOT NULL,
  entity_id      VARCHAR(50) NULL,
  action         VARCHAR(40) NOT NULL,
  old_value      LONGTEXT NULL,                   -- JSON text
  new_value      LONGTEXT NULL,                   -- JSON text
  user_id        INT UNSIGNED NULL,
  correlation_id VARCHAR(64) NULL,
  created_at     DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (log_id),
  KEY idx_audit_entity (entity_type, entity_id),
  KEY idx_audit_corr (correlation_id),
  KEY idx_audit_time (created_at),
  CONSTRAINT fk_audit_user FOREIGN KEY (user_id) REFERENCES users (user_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- E4 alerts (low stock, out of stock, expiry, receiving discrepancy).
-- open_key is set while an alert is open, so the same alert is not raised
-- twice; it is cleared (NULL) when the alert is resolved.
CREATE TABLE IF NOT EXISTS alerts (
  alert_id    BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  alert_type  ENUM('LOW_STOCK','OUT_OF_STOCK','EXPIRY_SOON','EXPIRED','DISCREPANCY') NOT NULL,
  severity    ENUM('INFO','WARNING','CRITICAL') NOT NULL,
  product_id  INT UNSIGNED NULL,
  batch_id    INT UNSIGNED NULL,
  message     VARCHAR(255) NOT NULL,
  status      ENUM('OPEN','RESOLVED') NOT NULL DEFAULT 'OPEN',
  open_key    VARCHAR(80) NULL,
  created_at  DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  resolved_at DATETIME NULL,
  PRIMARY KEY (alert_id),
  UNIQUE KEY uq_alert_open (open_key),
  KEY idx_alert_status (status, alert_type),
  CONSTRAINT fk_alert_product FOREIGN KEY (product_id) REFERENCES products (product_id),
  CONSTRAINT fk_alert_batch FOREIGN KEY (batch_id) REFERENCES batches (batch_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- E1 read view: stock per batch per bin, derived from the ledger.
-- Used for FEFO picking and availability (a batch's quantity is never stored
-- separately, so it can never disagree with the ledger).
CREATE OR REPLACE VIEW v_batch_stock AS
SELECT l.batch_id, l.bin_id, b.product_id, b.batch_number, b.manufacture_date, b.expiry_date,
       SUM(l.quantity) AS qty
FROM stock_ledger l
JOIN batches b ON b.batch_id = l.batch_id
GROUP BY l.batch_id, l.bin_id, b.product_id, b.batch_number, b.manufacture_date, b.expiry_date;

INSERT INTO schema_meta (meta_key, meta_value) VALUES ('schema_version', '3-integrated')
  ON DUPLICATE KEY UPDATE meta_value = '3-integrated';
