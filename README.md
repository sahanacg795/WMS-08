# 🏭 Warehouse Management System (WMS) — MVP Edition

> **Hubballi Central Logistics & Warehousing Hub**  
> Serving APMC Amargol, Tarihal Industrial Estate & Gabbur facilities, Karnataka, India.

A lightweight, zero-dependency, cross-platform implementation of the Warehouse Management System designed to run on **Windows, macOS, and Linux** with **zero setup** — no external MySQL daemon, no Java runtime, and no native C++ compilation required.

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
* **Zero-Friction Engine:** Pure WebAssembly SQLite (`sql.js`) that persists directly to disk with zero native dependencies.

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

| Role | Username | Password | Full Name / Scope | Email |
|---|---|---|---|---|
| 👑 **ADMIN** | `admin` | `admin123` | Admin | `admin@hubballiwms.in` |
| 🏢 **MANAGER** | `manager` | `manager123` | Manager | `manager@hubballiwms.in` |
| 👷 **STAFF** | `staff` | `staff123` | Staff | `staff@hubballiwms.in` |

> 💡 **Forgot Password or Need a Role Change?**  
> On the login screen, click the **"Reset Credentials"** tab. Enter the target username or email to update the password, assign a new role, or rename the username. The backend will update SQLite and auto-fill your login form immediately.

---

## 🚀 Quick Start (Runs on Any System)

### Prerequisites
* **[Node.js 18+](https://nodejs.org/)** (includes npm)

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
| **Backend API** | [http://localhost:4000](http://localhost:4000) | Express REST API powered by WASM SQLite |

---

## 🗄️ Database & SQL Scripts

All schema definitions and seed data are stored in human-readable, ANSI-standard SQL files under [`database/`](./database):

* **[`database/schema.sql`](./database/schema.sql):** DDL scripts creating `users`, `categories`, and `products` tables with foreign keys and timestamp triggers.
* **[`database/data.sql`](./database/data.sql):** Seed script pre-populating default users, 5 commodity categories, and 16 Hubballi APMC & Tarihal industrial commodities.
* **Database File:** Persisted locally at `backend/data/warehouse.db`.
* **Database Reset:** To wipe and re-seed the database at any time, delete `backend/data/warehouse.db` and restart the application.

---

## 📡 REST API Reference

### 🔐 Authentication (`/api/auth`)
| Method | Endpoint | Description | Request Payload |
|---|---|---|---|
| `POST` | `/api/auth/login` | Authenticate operator | `{ "username": "admin", "password": "admin123" }` |
| `POST` | `/api/auth/reset` | Reset password/role/username | `{ "identifier": "admin", "newPassword": "...", "newRole": "ADMIN" }` |
| `GET` | `/api/auth/users` | List registered operators | *None* |

### 📦 Products (`/api/products`)
| Method | Endpoint | Description | Query Parameters |
|---|---|---|---|
| `GET` | `/api/products` | List all commodities | `?search=chilli&category_id=1` |
| `GET` | `/api/products/stats` | High-density dashboard stats | *None* |
| `GET` | `/api/products/:id` | Get commodity by ID | *None* |
| `POST` | `/api/products` | Register new SKU | `{ "sku": "...", "name": "...", "price": 100, ... }` |
| `PUT` | `/api/products/:id` | Update commodity details | `{ "quantity": 150, ... }` |
| `DELETE`| `/api/products/:id` | De-register SKU | *None* |

### 🏷️ Categories (`/api/categories`)
| Method | Endpoint | Description | Request Payload |
|---|---|---|---|
| `GET` | `/api/categories` | List all categories with SKU counts | *None* |
| `POST` | `/api/categories` | Create new commodity sector | `{ "name": "...", "description": "..." }` |
| `PUT` | `/api/categories/:id` | Update category | `{ "name": "...", "description": "..." }` |
| `DELETE`| `/api/categories/:id` | Remove category | *None* |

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
│   ├── db/init.js             # WASM SQLite engine reading schema.sql & data.sql
│   ├── routes/
│   │   ├── auth.js            # Login, credential reset, and user directory
│   │   ├── products.js        # Product CRUD, live stats & sector breakdowns
│   │   └── categories.js      # Category management
│   └── data/warehouse.db      # SQLite persistent file (auto-generated)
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

1. **Why `sql.js` (WebAssembly SQLite)?**  
   Standard `better-sqlite3` requires local C++ build tools (`node-gyp`, Python, Visual Studio C++ on Windows, Xcode on macOS). On Windows machines without C++ build environments, `npm install` frequently fails. `sql.js` compiles SQLite to pure WebAssembly, allowing it to execute inside pure Node.js with **zero native compilation steps**.
2. **Why Native Batch & PowerShell Scripts?**  
   Windows Command Prompt cannot run bash `.sh` scripts. Providing both `run.bat` and `run.ps1` allows Windows operators to double-click to launch, while macOS and Linux users run `run.sh`.
3. **No External Port Binding Conflicts:**  
   The application runs on local port `3000` (Vite UI) and port `4000` (Express API) with automatic proxying to avoid CORS restrictions.
