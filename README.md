# 🏭 Warehouse Management System (WMS) — MVP Edition

> **Hubballi Central Logistics & Warehousing Hub**  
> Serving APMC Amargol, Tarihal Industrial Estate & Gabbur facilities, Karnataka, India.

A lightweight, cross-platform grocery Warehouse Management System for **Windows, macOS, and Linux**: Node.js + Express backend on **MySQL 8**, React + Vite frontend. No Java runtime and no native C++ compilation required (the MySQL driver `mysql2` is pure JavaScript).

---

## 🗺️ 3-Phase Implementation Strategy

The project is structured into three progressive, modular phases:

```
┌─────────────────────────────────┐     ┌─────────────────────────────────┐     ┌─────────────────────────────────┐
│       PHASE 1 (COMPLETED)       │ ──► │       PHASE 2 (PLANNED)         │ ──► │       PHASE 3 (PLANNED)         │
│  Core Inventory & Authentication│     │ Inward/Outward Order Movement   │     │ Logistics Analytics & Suppliers │
└─────────────────────────────────┘     └─────────────────────────────────┘     └─────────────────────────────────┘
 • Operator Auth & Role Reset            • Inbound Purchase Receiving            • Predictive Reorder Engine
 • Standalone SQL Schema & Seeds         • Outbound Sales Dispatch               • Supplier Directory & Scorecards
 • Product SKU Catalog & CRUD            • Atomic Inventory Deductions           • Deep Analytics & Report Exports
 • Category Management                   • Order State Machine                   • Multi-Warehouse Location Routing
 • Real-time Low-Stock Alerts            • Negative Stock Prevention             • Audit Log Ledger
 • Modern Clean Slate UI + SVGs
```

### 🟢 Phase 1: Core Inventory & Auth (Current)
* **Authentication & RBAC:** Three distinct operator roles (`ADMIN`, `MANAGER`, `STAFF`) with quick 1-click login and a self-service credential recovery tool to reset passwords, usernames, and roles.
* **Master Inventory Catalog:** Track commodities with SKU code, unit valuation (INR ₹), physical stock, minimum reorder threshold, and warehouse rack/aisle locations.
* **Grocery-only scope:** 8 grocery categories (Staples & Grains, Pulses & Spices, Edible Oils & Ghee, Dairy & Eggs, Fruits & Vegetables, Beverages, Packaged Foods & Snacks, Frozen Foods).
* **Grocery fields:** unit of measure, batch/lot number, expiry date, perishable flag and storage type (Ambient / Chilled / Frozen).
* **Expiry control:** expiring-soon (7 days) and expired alerts on the dashboard, FEFO pick list (`GET /api/products/fefo?q=`), and expired batches cannot be dispatched.
* **High-Density Operations Dashboard:** Visual inventory health metrics, commodity valuation breakdown bars, warehouse aisle utilization map, and low-stock attention queues.
* **MySQL 8 Storage:** InnoDB tables with foreign keys, unique constraints and a non-negative stock check; stock movements run in transactions with row locks.

### 🟡 Phase 2: Inward/Outward Order Fulfillment (Next)
* **Inbound (Purchase Orders):** Receiving goods from local farmers and manufacturers; automatically increments bin stock upon arrival.
* **Outbound (Sales Orders):** Dispatching shipments to retail and distribution centers; verifies stock sufficiency and deducts quantities atomically.
* **Order Status Pipeline:** `PENDING` ➔ `PROCESSING` ➔ `SHIPPED` ➔ `DELIVERED` (or `CANCELLED`).
* **Concurrency Protection:** Guardrails to prevent race conditions and negative inventory balances during peak dispatches.

### 🟣 Phase 3: Logistics Analytics & Suppliers (Final)
* **Supplier Directory:** Partner directory (Tarihal manufacturers, APMC commission agents) with status tracking (`ACTIVE`, `INACTIVE`, `BLOCKED`).
* **Advanced Visual Analytics:** Historical volume trends, monthly turnover rate, and sector velocity charts.
* **Data Export:** CSV and PDF ledger export for audit compliance.

---

## 📸 Screenshots

Captured from a fresh install (Phase 1, seeded data, signed in as `admin`).

### Operator Sign In
![Operator sign-in screen with quick role login](docs/screenshots/01-login.png)

### Reset Credentials
![Reset credentials tab on the login screen](docs/screenshots/02-reset-credentials.png)

### Operations Dashboard
![Operations dashboard with stock health, valuation breakdown and aisle utilization](docs/screenshots/03-dashboard.png)

### Inventory Master
![Inventory master table with search, filters and quick stock adjustments](docs/screenshots/04-inventory.png)

### Register New SKU
![Register new warehouse SKU dialog](docs/screenshots/05-product-modal.png)

### Categories
![Commodity categories with SKU counts](docs/screenshots/06-categories.png)

---

## 🔑 Default Login Credentials & Roles

Six roles from the Sprint 1 design. Passwords are stored as bcrypt hashes; login returns a JWT token that every other endpoint requires.

| Role | Username | Password | Can do |
|---|---|---|---|
| **ADMIN** | `admin` | `admin123` | Everything, including user and role changes |
| **MANAGER** | `manager` | `manager123` | All stock operations, master data, ledger |
| **RECEIVING** | `receiving` | `receiving123` | Create batches, stock-in, returns, view ledger |
| **WAREHOUSE** | `warehouse` | `warehouse123` | Products, bins, batches, stock-in, adjustments, transfers |
| **ORDER** | `order` | `order123` | Read stock, customer returns |
| **DISPATCH** | `dispatch` | `dispatch123` | Read stock, stock-out (dispatch) |

> **Credential changes** need an admin: on the login screen open **Reset Credentials** and enter the admin username and password to authorise the change.

---

## 🚀 Quick Start (Runs on Any System)

### Prerequisites
* **[Node.js 18+](https://nodejs.org/)** (includes npm)
* **MySQL 8.0+** running locally (MariaDB 10.6+ also works)
  * macOS: `brew install mysql && brew services start mysql`
  * Windows: [MySQL Installer](https://dev.mysql.com/downloads/installer/)
  * Linux: `sudo apt install mysql-server`

### Database configuration (one time)
```bash
cp backend/.env.example backend/.env   # Windows: copy backend\.env.example backend\.env
```
Edit `backend/.env` with your MySQL user and password. The backend creates the `hubballi_wms` database, its tables and the seed data automatically on first start; you don't need to run any SQL by hand.

---

### Option A: 1-Click Native Launchers

* **Windows Command Prompt (CMD):**
  ```cmd
  run.bat
  ```
  *(Or simply double-click `run.bat` in File Explorer)*

* **Windows PowerShell:**
  ```powershell
  .\run.ps1
  ```

* **macOS / Linux:**
  ```bash
  ./run.sh
  ```

---

### Option B: Universal npm Command

```bash
# 1. Install all dependencies (root, backend, frontend)
npm run install:all

# 2. Launch both API and UI servers concurrently
npm start
```

| Application | Local URL | Description |
|---|---|---|
| **Frontend UI** | [http://localhost:3000](http://localhost:3000) | Vite + React Modern Clean Slate interface |
| **Backend API** | [http://localhost:4000](http://localhost:4000) | Express REST API on MySQL |

---

## 🗄️ Database & SQL Scripts

MySQL scripts under [`database/`](./database), following the approved Sprint 1 design (section 4.15, "ledger first"):

* **[`database/schema.sql`](./database/schema.sql):** `users`, `categories`, `products` (master data, **no quantity column**), `bins`, `batches`, `stock_ledger` (immutable, unique `idempotency_key`), `stock_balance` (per product + bin, `CHECK available_qty >= 0`), and the view `v_batch_stock`.
* **[`database/data.sql`](./database/data.sql):** generated by `npm run seed:generate --prefix backend`: 6 users, 8 categories, 28 bins, 25 products, 26 batches. Opening stock is loaded as `STOCK_IN` ledger rows, and balances are derived from them.
* **Connection settings:** `backend/.env` (`DB_HOST`, `DB_PORT`, `DB_USER`, `DB_PASSWORD`, `DB_NAME`, `JWT_SECRET`).
* **Database reset:** `npm run db:reset --prefix backend` drops and rebuilds the database. Needed once if your database was created by the older schema (the backend refuses to start on it and says so).

---

## 📡 REST API Reference

Base URL `http://localhost:4000/api`. Every endpoint except login and `/api/health` needs `Authorization: Bearer <token>`.

### E2 - Authentication (`/api/auth`)
| Method | Endpoint | Who | Description |
|---|---|---|---|
| `POST` | `/api/auth/login` | public | `{ username, password }` -> `200 { token, role, user_id, ... }`; `401` invalid |
| `GET` | `/api/auth/me` | any role | Current user from the token |
| `POST` | `/api/auth/reset` | ADMIN | `{ identifier, newUsername?, newPassword?, newRole? }` |
| `GET` | `/api/auth/users` | ADMIN | Users and roles (no password fields) |

### E2 - Stock transactions (`/api/transactions`) - the only way stock changes
| Method | Endpoint | Who | Description |
|---|---|---|---|
| `POST` | `/api/transactions` | per type (below) | `{ type, product_id, bin_id, batch_id, quantity, to_bin_id?, reason?, reference_type?, reference_id?, idempotency_key }` -> `200 { ledger_id, new_balance, ... }`; `400` invalid; `403` role; `409` key already used (body has `original`); `422` insufficient stock / capacity / storage / expired |
| `GET` | `/api/transactions` | ADMIN, MANAGER, RECEIVING, WAREHOUSE | Ledger rows; filters `product_id`, `bin_id`, `batch_id`, `type`, `limit` |
| `GET` | `/api/transactions/:id` | same | One ledger row |

Types: `STOCK_IN` (Admin, Manager, Receiving, Warehouse) · `STOCK_OUT` (Admin, Manager, Dispatch) · `ADJUSTMENT` signed, reason required (Admin, Manager, Warehouse) · `TRANSFER` two ledger legs (Admin, Manager, Warehouse) · `RETURN` (Admin, Manager, Receiving, Order).

### E1 - Inventory (`/api/products`, `/api/categories`, `/api/bins`, `/api/batches`, `/api/stock`)
Reads: any logged-in role. Writes: Admin, Manager, Warehouse (batches also Receiving).

| Method | Endpoint | Description |
|---|---|---|
| `GET` | `/api/products` | List with derived stock; `?search=`, `?category_id=`, `?storage_type=`, `?expiry=SOON\|EXPIRED`, `?sku=` (hash-map lookup, returns one product) |
| `GET` | `/api/products/sku/:sku` | Hash-map SKU lookup |
| `GET` | `/api/products/stats` | Dashboard counts, low-stock and expiry alerts, bin utilisation |
| `POST` / `PUT` / `DELETE` | `/api/products[/:id]` | Master data only; `quantity` is rejected (`400`); delete blocked if ledger history (`409`) |
| `GET` / `POST` / `PUT` / `DELETE` | `/api/categories[/:id]` | Categories |
| `GET` / `POST` / `PUT` / `DELETE` | `/api/bins[/:id]` | Bins (location, zone, storage type, capacity); `current_fill` is read-only |
| `GET` / `POST` | `/api/batches` | Batches (`?product_id=`, `?include_empty=true`); created empty, stock enters via `STOCK_IN` |
| `GET` | `/api/stock/availability?product_id=&bin_id=` | Balance + batches in FEFO order |
| `GET` | `/api/stock/fefo?product_id=&quantity=` | FEFO pick plan (skips expired batches) |

## 🧪 Automated Tests

```bash
npm test --prefix backend
```
31 engine-level tests (13 for E1, 18 for E2) run against a separate `<DB_NAME>_test` database that is rebuilt on every run, so your data is untouched. They cover normal, boundary and failure cases, RBAC, idempotency, concurrent dispatches, rollback and the ledger/balance invariant. Each test records what it observed in `backend/tests/results/*.json`.

---

## 📁 Repository Structure

```
mvp/
├── run.bat                    # Windows CMD 1-click launcher
├── run.ps1                    # Windows PowerShell launcher
├── run.sh                     # macOS / Linux launcher
├── package.json               # Root launcher orchestrating API and UI
├── README.md                  # User & developer guide
├── AGENTS.md                  # Autonomous AI Agent context specification
│
├── database/                  # Clean ANSI SQL scripts
│   ├── schema.sql             # Table definitions (users, categories, products)
│   ├── data.sql               # Hubballi seed commodities and default accounts
│   └── README.md              # Database documentation
│
├── backend/
│   ├── server.js              # Express API server (port 4000)
│   ├── .env.example           # MySQL connection settings (copy to .env)
│   ├── db/init.js             # MySQL pool; creates DB, runs schema.sql & data.sql
│   ├── core/                  # Engine registry + shared error handling
│   ├── engines/
│   │   ├── e1-inventory/      # E1: products, categories, bins, batches, SKU hash index, availability, FEFO
│   │   └── e2-transaction/    # E2: bcrypt/JWT auth, RBAC, ledger transactions with row locks + idempotency
│   ├── scripts/               # db-reset.js, generate-seed.js
│   └── tests/                 # node:test suites (TC-E1-xx, TC-E2-xx) + results/
│
└── frontend/
    ├── vite.config.js         # Vite dev server + proxy configuration
    ├── index.html             # Web app entry point with SVG favicon
    └── src/
        ├── App.jsx            # Auth guard & top-level view routing
        ├── index.css          # Modern Clean Slate / Linear design system
        ├── api/axios.js       # Pre-configured HTTP client
        ├── components/
        │   ├── Icons.jsx      # Custom vector SVG icon library (zero emojis)
        │   ├── Layout.jsx     # Modern sidebar & operational top bar
        │   ├── ProductModal.jsx # Fast SKU registration with aisle helpers
        │   └── ConfirmDialog.jsx # Safe deletion confirmation dialog
        └── pages/
            ├── Login.jsx      # Operator sign-in & credential recovery
            ├── Dashboard.jsx  # High-density terminal command dashboard
            ├── Inventory.jsx  # High-density inventory master & inline stock adjustments
            └── Categories.jsx # Category sectors & SKU counts
```

---

## 🛠️ Technical Details & Cross-Platform Guarantee

1. **Why MySQL + `mysql2`?**  
   MySQL is the database specified in the Team 8 design handbook, and InnoDB gives real transactions and row locks for stock movements. The `mysql2` driver is pure JavaScript, so `npm install` still needs no C++ build tools on any OS.
2. **Why Native Batch & PowerShell Scripts?**  
   Windows Command Prompt cannot run bash `.sh` scripts. Providing both `run.bat` and `run.ps1` allows Windows operators to double-click to launch, while macOS and Linux users run `run.sh`.
3. **No External Port Binding Conflicts:**  
   The application runs on local port `3000` (Vite UI) and port `4000` (Express API). The UI calls the API directly on port 4000 (CORS enabled); override with `VITE_API_URL`.
