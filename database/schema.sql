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
-- Ownership: E1 Inventory  -> categories, products, bins, batches, stock_balance
--            E2 Transaction -> users, stock_ledger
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

-- E1: warehouse bins (FR5). One warehouse, many bins.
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

-- E1: batches for FIFO/FEFO (FR6). A batch belongs to one product and is put away in one bin.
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

-- E1-owned balance view, written only by E2 inside the ledger transaction (FR3)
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
  CONSTRAINT chk_balance_reserved CHECK (reserved_qty >= 0)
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

INSERT IGNORE INTO schema_meta (meta_key, meta_value) VALUES ('schema_version', '2-ledger');
