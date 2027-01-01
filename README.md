# Warehouse Management System (WMS) - MVP Edition

> **Hubballi Central Logistics & Warehousing Hub**  
> Serving APMC Amargol, Tarihal Industrial Estate & Gabbur facilities, Karnataka, India.

A lightweight, cross-platform grocery Warehouse Management System for **Windows, macOS, and Linux**: Node.js + Express backend on **MySQL 8**, React + Vite frontend. No Java runtime and no native C++ compilation required (the MySQL driver `mysql2` is pure JavaScript).

---

## Engines and sprint status

Four engines from the approved Sprint 1 design, all implemented and integrated (Sprint 3 / Gate 4):

| Engine | Owner | What it does | Main API |
|---|---|---|---|
| **E1 Inventory** | Srusti S Koliwad | Products, categories, bins, batches, SKU hash index, availability, FEFO, inbound receiving (PO → ASN → GRN), stock/expiry alert rules | `/api/products`, `/api/bins`, `/api/batches`, `/api/stock`, `/api/suppliers`, `/api/purchase-orders`, `/api/asns` |
| **E2 Transaction & Concurrency** | Kanchana H | Login (bcrypt + JWT), RBAC, the stock ledger: every stock change, row locks in a fixed order, idempotency keys, deadlock retry, reservations | `/api/auth`, `/api/transactions` |
| **E3 Order & Dispatch** | Sahana C Gunjetti | Customer orders, priority queue, FEFO allocation (reserves stock), pick, pack, dispatch, backorders, returns, cancel | `/api/orders` |
| **E4 Audit, Reporting & Traceability** | Sahana C Gunjetti | Append-only audit log (DB triggers), correlation IDs, alerts, stock-movement / order / bin reports, requirement traceability | `/api/reports` |

Order lifecycle: `CREATED → PICKING / PARTIALLY_FULFILLED / BACKORDERED → PACKED → DISPATCHED → RETURNED` (plus `CANCELLED`).
Purchase order lifecycle: `DRAFT → SENT → PARTIALLY_RECEIVED → RECEIVED → CLOSED`.

Engine boundaries: E3 never writes stock tables itself; it calls E1 for availability/reservations and E2 for `STOCK_OUT` / `RETURN`, inside its own database transaction, so order state, ledger and audit commit or roll back together.

---

## Screenshots

Captured from a fresh install (Sprint 1–2 screens, seeded data, signed in as `admin`; Sprint 3 receiving, orders and reports screens are in `docs/evidence/ui/`).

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

## Default Login Credentials & Roles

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

## Quick Start (Runs on Any System)

### Prerequisites
* **[Node.js 18+](https://nodejs.org/)** (includes npm)
* **MySQL 8.0+** running locally (MariaDB 10.6+ also works)
  * macOS: `brew install mysql && brew services start mysql`
  * Windows: [MySQL Installer](https://dev.mysql.com/downloads/installer/) (keep the default *MySQL80* Windows service running)
  * Linux: `sudo apt install mysql-server`

### What happens on first start
The backend creates the `hubballi_wms` database, its tables and the demo data (imported from the Kaggle grocery dataset, see [Database & SQL Scripts](#database--sql-scripts)). If you already have a `hubballi_wms` database built from older tables or the earlier dummy data, it is **dropped and rebuilt automatically, once**; later starts keep your data. You don't need to run any SQL by hand.

---

### Windows

1. Open **Command Prompt** in the project folder (in File Explorer: type `cmd` in the address bar and press Enter).
2. Create your settings file, then open it and set `DB_USER` / `DB_PASSWORD` to your MySQL login:
   ```cmd
   copy backend\.env.example backend\.env
   notepad backend\.env
   ```
3. Start the app (installs dependencies on the first run):
   ```cmd
   run.bat
   ```
   *(Or double-click `run.bat` in File Explorer.)*

   **PowerShell** instead of Command Prompt:
   ```powershell
   powershell -ExecutionPolicy Bypass -File .\run.ps1
   ```
   (`.\run.ps1` alone works if your execution policy already allows local scripts.)
4. Open http://localhost:3000 and sign in (see [Default Login Credentials](#default-login-credentials--roles)). Stop with `Ctrl+C`.

Other commands (Command Prompt or PowerShell), run the automated tests:
```cmd
npm test --prefix backend
```
Wipe and reload the database now (deletes its data):
```cmd
npm run db:reset --prefix backend -- --yes
```

---

### macOS / Linux

1. Open **Terminal** in the project folder.
2. Create your settings file, then set `DB_USER` / `DB_PASSWORD` to your MySQL login (Homebrew MySQL: user `root`, empty password unless you set one):
   ```bash
   cp backend/.env.example backend/.env
   open -e backend/.env        # Linux: nano backend/.env
   ```
3. Start the app (installs dependencies on the first run):
   ```bash
   chmod +x run.sh             # first time only
   ./run.sh
   ```
4. Open http://localhost:3000 and sign in. Stop with `Ctrl+C`.

Other commands:
```bash
npm test --prefix backend                  # run the automated tests
npm run db:reset --prefix backend -- --yes # wipe and reload the database now
```

---

### Any system: plain npm commands

```bash
npm run install:all   # install root, backend and frontend dependencies
npm start             # start API (port 4000) and UI (port 3000) together
```

| Application | Local URL | Description |
|---|---|---|
| **Frontend UI** | [http://localhost:3000](http://localhost:3000) | Vite + React Modern Clean Slate interface |
| **Backend API** | [http://localhost:4000](http://localhost:4000) | Express REST API on MySQL |

---

## Database & SQL Scripts

MySQL scripts under [`database/`](./database), following the approved Sprint 1 design (section 4.15, "ledger first"):

* **[`database/schema.sql`](./database/schema.sql):** E1/E2 tables `users`, `categories`, `products` (master data, **no quantity column**), `bins`, `batches`, `stock_ledger` (immutable, unique `idempotency_key`), `stock_balance` (per product + bin, `CHECK available_qty >= 0`, `reserved_qty <= available_qty`), `batch_reservations`, the view `v_batch_stock`; receiving `suppliers`, `purchase_orders`, `po_lines`, `asns`, `grns`, `grn_lines`; E3 `customer_orders`, `order_lines`, `pick_lists`, `dispatch_notes`, `order_returns`; E4 `audit_log`, `alerts`.
* **[`database/audit_triggers.sql`](./database/audit_triggers.sql):** triggers that refuse `UPDATE`/`DELETE` on `audit_log` and `stock_ledger`; installed automatically at start-up.
* **[`database/data.sql`](./database/data.sql):** the demo data the app starts with, imported from the Kaggle [Grocery Inventory and Sales Dataset](https://www.kaggle.com/datasets/salahuddinahmedshuvo/grocery-inventory-and-sales-dataset) by `npm run seed:kaggle --prefix backend` (put the CSV in `database/kaggle/` first; see [`database/kaggle/README.md`](./database/kaggle/README.md)). Opening stock is loaded as `STOCK_IN` ledger rows, and balances are derived from them.
* **[`database/test_fixture.sql`](./database/test_fixture.sql):** the small fixed data set the automated tests run on (6 users, 8 categories, 28 bins, 25 products, 26 batches, 3 suppliers, known quantities). Generated by `npm run seed:generate --prefix backend`.
* **Connection settings:** `backend/.env` (`DB_HOST`, `DB_PORT`, `DB_USER`, `DB_PASSWORD`, `DB_NAME`, `JWT_SECRET`).
* **Automatic rebuild:** on start the backend compares a fingerprint of `schema.sql` + `data.sql` with the one stored in the database. If the database was built from older files (for example the earlier dummy data), it is dropped and rebuilt with the current tables and the Kaggle data, once; later starts keep your data. Set `DB_AUTO_REBUILD=false` in `backend/.env` to turn this off.
* **Database reset:** `npm run db:reset --prefix backend` drops and rebuilds the database on demand (`-- --yes` skips the prompt).

---

## REST API Reference

Base URL `http://localhost:4000/api`. Every endpoint except login, `/api/health` and `/api/engines` needs `Authorization: Bearer <token>`.

The same API is described in OpenAPI 3.0 format in [`docs/openapi.json`](./docs/openapi.json) (open it in Swagger Editor or import it into Postman). TC-E4-13 fails if a route is added without documenting it.

**Paging:** `/api/products`, `/api/transactions`, `/api/reports/alerts`, `/audit`, `/stock-movement` and `/order-history` accept `?limit=&offset=`. The `X-Total-Count` header gives the number of all matching rows. Without `limit` and `offset`, products, stock movement and order history return every row; transactions and audit return the latest 100 and alerts the first 500. Report summaries always cover every matching row.

**Requirement numbers** in this repo (FR1–FR9) follow section S2 of the project portfolio.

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
| `GET` | `/api/transactions` | ADMIN, MANAGER, RECEIVING, WAREHOUSE | Ledger rows; filters `product_id`, `bin_id`, `batch_id`, `type`; `limit`, `offset` |
| `GET` | `/api/transactions/:id` | same | One ledger row |

Types: `STOCK_IN` (Admin, Manager, Receiving, Warehouse) · `STOCK_OUT` (Admin, Manager, Dispatch) · `ADJUSTMENT` signed, reason required (Admin, Manager, Warehouse) · `TRANSFER` two ledger legs (Admin, Manager, Warehouse) · `RETURN` (Admin, Manager, Receiving, Order).

### E1 - Inventory (`/api/products`, `/api/categories`, `/api/bins`, `/api/batches`, `/api/stock`)
Reads: any logged-in role. Writes: Admin, Manager, Warehouse (batches also Receiving).

| Method | Endpoint | Description |
|---|---|---|
| `GET` | `/api/products` | List with derived stock; `?search=`, `?category_id=`, `?storage_type=`, `?expiry=SOON\|EXPIRED`, `?sku=` (hash-map lookup, returns one product), `?limit=&offset=` |
| `GET` | `/api/products/sku/:sku` | Hash-map SKU lookup |
| `GET` | `/api/products/stats` | Dashboard counts, low-stock and expiry alerts, bin utilisation |
| `POST` / `PUT` / `DELETE` | `/api/products[/:id]` | Master data only; `quantity` is rejected (`400`); delete blocked if ledger history (`409`) |
| `GET` / `POST` / `PUT` / `DELETE` | `/api/categories[/:id]` | Categories |
| `GET` / `POST` / `PUT` / `DELETE` | `/api/bins[/:id]` | Bins (location, zone, storage type, capacity); `current_fill` is read-only |
| `GET` / `POST` | `/api/batches` | Batches (`?product_id=`, `?include_empty=true`); created empty, stock enters via `STOCK_IN` |
| `GET` | `/api/stock/availability?product_id=&bin_id=` | Balance + batches in FEFO order |
| `GET` | `/api/stock/fefo?product_id=&quantity=` | FEFO pick plan (skips expired and reserved stock) |

### E1 - Inbound receiving, FR6 (`/api/suppliers`, `/api/purchase-orders`, `/api/asns`)
Reads: any role. Writes: Admin, Manager, Receiving.

| Method | Endpoint | Description |
|---|---|---|
| `GET` / `POST` | `/api/suppliers` | Supplier list / add |
| `GET` / `POST` | `/api/purchase-orders[/:id]` | POs with lines, ASNs and GRNs; `POST { supplier_id, lines: [{ product_id, ordered_qty }] }` → `DRAFT` |
| `POST` | `/api/purchase-orders/:id/send` · `/close` | `DRAFT → SENT`; close a (partially) received PO |
| `POST` | `/api/purchase-orders/:id/asn` | `{ expected_date }` advance shipping notice |
| `POST` | `/api/asns/:id/arrive` | `{ actual_date? }` truck arrived |
| `POST` | `/api/asns/:id/grn` | `{ lines: [{ po_line_id, accepted_qty, rejected_qty, batch_number, bin_id, expiry_date? }] }` — creates the batch and posts `STOCK_IN` through E2 in one transaction; over-receipt `422`; rejected units raise a `DISCREPANCY` alert |

### E3 - Orders (`/api/orders`)
| Method | Endpoint | Who | Description |
|---|---|---|---|
| `GET` | `/api/orders[?status=]` · `/api/orders/:id` · `/api/orders/queue` | any role | Orders; one order with lines, picks, dispatch notes, returns; waiting queue in priority order |
| `POST` | `/api/orders` | Admin, Manager, Order | `{ customer_ref, priority 1-5, delivery_date?, lines: [{ product_id, quantity }] }` |
| `POST` | `/api/orders/process-next` · `/:id/allocate` | Admin, Manager, Order, Warehouse | FEFO allocation from free stock; reserves it; short quantity is backordered. Two workers never get the same order |
| `POST` | `/api/orders/:id/pick` | Admin, Manager, Warehouse, Dispatch | `{ picks?: [{ pick_id, picked_qty }] }`; short picks release reservation and backorder |
| `POST` | `/api/orders/:id/pack` · `/dispatch` | Admin, Manager, Dispatch | Dispatch posts one `STOCK_OUT` per pick (consumes the reservation) and a dispatch note |
| `POST` | `/api/orders/:id/returns` | Admin, Manager, Order, Receiving | `{ line_id, quantity, reason, disposition: RESTOCK\|SCRAP\|HOLD }`; RESTOCK posts `RETURN` |
| `POST` | `/api/orders/:id/cancel` | Admin, Manager, Order | Releases reserved stock |

### E4 - Reports and audit (`/api/reports`)
| Method | Endpoint | Who | Description |
|---|---|---|---|
| `GET` | `/api/reports/alerts[?status=&type=]` | any role | Low stock, out of stock, expiry soon, expired, receiving discrepancy |
| `GET` | `/api/reports/summary` · `/stock-movement` · `/order-history` · `/bin-utilisation` | Admin, Manager | Reports (`?from=&to=` dates); order history includes fill rate |
| `GET` | `/api/reports/audit[?entity_type=&entity_id=&engine=&action=&correlation_id=]` | Admin, Manager | Append-only audit trail |
| `GET` | `/api/reports/traceability` | Admin, Manager | `docs/traceability.json` with which tests have recorded results |

Every response carries an `X-Correlation-Id` header (send your own to reuse it); error bodies include `correlation_id`, and every audit row written by that request has the same id.

## Automated Tests

```bash
npm test --prefix backend      # 81 tests: engines, pairwise integration, system/E2E, concurrency
npm run kpi --prefix backend   # NFR1 latency + NFR2 consistency under concurrent load (on the Kaggle data)
```
Tests run against a separate `<DB_NAME>_test` database that is rebuilt per file from `database/test_fixture.sql` (fixed quantities), so your data is untouched. Same commands on Windows, macOS and Linux.

| File | IDs | Covers |
|---|---|---|
| `e1-inventory.test.js` | TC-E1-01…13, 21 | Master data, paging, SKU index, availability, FEFO, bins/batches |
| `e1-receiving.test.js` | TC-E1-14…20 | PO → ASN → GRN, over-receipt, discrepancy alert, E1→E2 stock-in |
| `e2-transaction.test.js` | TC-E2-01…18 | Auth, RBAC, all transaction types, idempotency, rollback, concurrent dispatch |
| `e2-feedback.test.js` | TC-E2-19…26 | AI Mentor items: same-batch race in a two-batch bin, parallel put-away, RETURN, forced deadlock retry, 503 + Retry-After, append-only ledger, SKU lookup timing, reserved ≤ on-hand constraint |
| `e3-orders.test.js` | TC-E3-01…16 | Orders, queue, FEFO allocation, reservations, pick/pack/dispatch, backorder, returns, cancel |
| `e4-audit.test.js` | TC-E4-01…13 | Audit rows per change, append-only triggers, correlation IDs, alerts, reports, report paging, API document matches the routes |
| `system.test.js` | TC-SYS-01…05 | End-to-end receive → order → dispatch → return; mixed concurrent load; queue workers; reservation race |

Each test records what it observed in `backend/tests/results/*.json`; `npm run kpi` writes `tests/results/kpi.json`. Defects found by these tests are in [`docs/defect-log.md`](./docs/defect-log.md).

---

## Repository Structure

```
mvp/
├── run.bat                    # Windows CMD 1-click launcher
├── run.ps1                    # Windows PowerShell launcher
├── run.sh                     # macOS / Linux launcher
├── package.json               # Root launcher orchestrating API and UI
├── README.md                  # User & developer guide
│
├── database/                  # Clean ANSI SQL scripts
│   ├── schema.sql             # 22 tables + v_batch_stock view (ledger-first design)
│   ├── audit_triggers.sql     # Makes audit_log append-only
│   ├── data.sql               # demo data imported from Kaggle + default accounts
│   └── README.md              # Database documentation
│
├── backend/
│   ├── server.js              # Express API server (port 4000)
│   ├── .env.example           # MySQL connection settings (copy to .env)
│   ├── db/init.js             # MySQL pool; creates DB, runs schema.sql & data.sql
│   ├── core/                  # Engine registry + shared error handling
│   ├── engines/
│   │   ├── e1-inventory/      # E1: products, categories, bins, batches, SKU index, FEFO, receiving, alert rules
│   │   ├── e2-transaction/    # E2: bcrypt/JWT auth, RBAC, ledger transactions with row locks + idempotency
│   │   ├── e3-orders/         # E3: orders, priority queue, allocation, pick/pack/dispatch, returns
│   │   └── e4-audit/          # E4: audit log, alerts, reports, traceability
│   ├── scripts/               # db-reset.js, import-kaggle.js, generate-seed.js, seed-sql.js, kpi.js
│   └── tests/                 # node:test suites (TC-E1/E2/E3/E4/SYS) + results/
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
            ├── Categories.jsx # Category sectors & SKU counts
            ├── Bins.jsx       # Bins and batches (FEFO)
            ├── Ledger.jsx     # Stock ledger
            ├── Receiving.jsx  # PO -> ASN -> GRN (E1)
            ├── Orders.jsx     # Orders, allocation, pick/pack/dispatch, returns (E3)
            └── Reports.jsx    # Alerts, reports, audit trail, traceability (E4)
│
└── docs/                      # PROJECT_STRUCTURE.md, traceability.json, defect-log.md, evidence/
```

---

## Deployment, rollback and recovery

The artefact runs on one machine (MySQL + Node). No secrets are in Git: copy `backend/.env.example` to `backend/.env` and set your own `DB_PASSWORD` and `JWT_SECRET`.

1. **Before upgrading**, back up the database:
   `mysqldump -u <user> -p --routines --triggers hubballi_wms > wms-backup-$(date +%F).sql`
2. **Upgrade:** `git fetch && git checkout <release tag>`, then `npm run install:all` and `npm start`. The backend applies the audit triggers at start-up and, if `schema.sql` or `data.sql` changed, drops and rebuilds the database with the new tables and data (this deletes data; restore what you need from the backup, or set `DB_AUTO_REBUILD=false` in `backend/.env` to keep the old database).
3. **Verify:** `GET http://localhost:4000/api/health` lists E1–E4 and `"triggersInstalled": true`; `npm test --prefix backend` passes (uses a separate test database).
4. **Roll back:** stop the servers, `git checkout <previous tag or commit>` (Gate 3 baseline: `40810dc`), recreate the database from the backup:
   `mysql -u <user> -p -e "DROP DATABASE hubballi_wms; CREATE DATABASE hubballi_wms"` then `mysql -u <user> -p hubballi_wms < wms-backup-<date>.sql`, and start again.
5. **Recovery after a crash:** every stock change is one MySQL transaction (ledger, balance, bin fill, reservations and audit together), so InnoDB recovery leaves no half-applied movement. Check with `npm run kpi --prefix backend` on a copy, or compare balances to the ledger with the `invariants()` check in `backend/tests/helpers.js`.

---

## Technical Details & Cross-Platform Guarantee

1. **Why MySQL + `mysql2`?**  
   MySQL is the database specified in the Team 8 design handbook, and InnoDB gives real transactions and row locks for stock movements. The `mysql2` driver is pure JavaScript, so `npm install` still needs no C++ build tools on any OS.
2. **Why Native Batch & PowerShell Scripts?**  
   Windows Command Prompt cannot run bash `.sh` scripts. Providing both `run.bat` and `run.ps1` allows Windows operators to double-click to launch, while macOS and Linux users run `run.sh`.
3. **No External Port Binding Conflicts:**  
   The application runs on local port `3000` (Vite UI) and port `4000` (Express API). The UI calls the API directly on port 4000 (CORS enabled); override with `VITE_API_URL`.
