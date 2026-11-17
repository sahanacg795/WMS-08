-- ====================================================================
-- Hubballi Grocery Warehouse Management System (WMS) - MVP Schema
-- Works natively on SQLite & MySQL
-- Location: Hubballi, Karnataka, India
-- ====================================================================

-- 1. Table: users
CREATE TABLE IF NOT EXISTS users (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  username    VARCHAR(50)  NOT NULL UNIQUE,
  email       VARCHAR(100) NOT NULL UNIQUE,
  password    VARCHAR(255) NOT NULL,
  role        VARCHAR(20)  NOT NULL DEFAULT 'STAFF',
  full_name   VARCHAR(100),
  created_at  DATETIME NOT NULL DEFAULT (datetime('now'))
);

-- 2. Table: categories
CREATE TABLE IF NOT EXISTS categories (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  name        VARCHAR(100) NOT NULL UNIQUE,
  description TEXT
);

-- 3. Table: products
CREATE TABLE IF NOT EXISTS products (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  sku             VARCHAR(50)  NOT NULL UNIQUE,
  name            VARCHAR(200) NOT NULL,
  description     TEXT,
  price           DECIMAL(10, 2) NOT NULL DEFAULT 0.00,
  quantity        INTEGER NOT NULL DEFAULT 0,
  min_stock_level INTEGER NOT NULL DEFAULT 10,
  location        VARCHAR(100),
  category_id     INTEGER REFERENCES categories(id) ON DELETE SET NULL,
  -- Grocery fields
  unit            VARCHAR(20)  NOT NULL DEFAULT 'pcs',     -- kg | g | L | ml | pcs | pack | bag | box | tray
  batch_no        VARCHAR(50),
  expiry_date     DATE,                                    -- NULL = non-expiring
  is_perishable   INTEGER NOT NULL DEFAULT 0,              -- 1 = short shelf life
  storage_type    VARCHAR(20)  NOT NULL DEFAULT 'AMBIENT', -- AMBIENT | CHILLED | FROZEN
  created_at      DATETIME NOT NULL DEFAULT (datetime('now')),
  updated_at      DATETIME NOT NULL DEFAULT (datetime('now'))
);
