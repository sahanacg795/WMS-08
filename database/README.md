# 🗄️ MVP Database Scripts

This folder contains the standalone SQL DDL and seed data scripts for Phase 1 of the Warehouse Management System.

### Files

- **`schema.sql`**: Table creation scripts (`users`, `categories`, `products`). Products carry grocery fields: `unit`, `batch_no`, `expiry_date`, `is_perishable`, `storage_type`.
- **`data.sql`**: Grocery seed data: 3 users, 8 grocery categories and 26 products. Expiry dates are relative to the seeding day (`date('now', '+N days')`).

### How It Works

1. **Automatic Initialization:** When you run `npm start` (or `./run.sh` / `run.bat`), the backend server reads these `.sql` files directly using `fs.readFileSync` and executes them against the embedded SQLite engine (`./backend/data/warehouse.db`).
2. **External Database (Optional):** These `.sql` files are standard ANSI SQL and can also be imported directly into MySQL, PostgreSQL, or SQLite CLI:
   ```bash
   # Import into MySQL
   mysql -u root -p warehouse_db < schema.sql
   mysql -u root -p warehouse_db < data.sql
   ```
