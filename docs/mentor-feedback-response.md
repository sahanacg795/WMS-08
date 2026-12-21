# AI Mentor feedback — what changed in the code

Source: *AI Mentor Feedback — Team 08 WMS, S1 Technical Reasoning* (S1, S2, second S1
and S1 Review-prep sessions; improvement items 1–40). This file records which items
were acted on in code, where, and the test that proves it. Design-only items are
listed at the end with their status.

## Done in code

| Item(s) | Change | Where | Evidence |
|---|---|---|---|
| 1, 23, S1 Q8 | Every availability read that guards a stock-out is a locking read: the batch quantity (`SUM(quantity) … FOR UPDATE`) and the batch reservation (`… FOR UPDATE`). Lock order is unchanged: bins → stock_balance → batch rows, ascending `bin_id`. | `backend/engines/e1-inventory/interface.js` (`getBatchStockInBin`, `getBatchReserved`) | TC-E2-19 |
| 2 | Test: two batches in one bin; 8 parallel dispatches of 3 from batch A (10 units) while batch B holds 20 → exactly 3 succeed, A ends at 1, B untouched, invariants hold. | `backend/tests/e2-feedback.test.js` | TC-E2-19 |
| 3 | Test: forced InnoDB deadlock (two transactions lock two bins in opposite order) → one victim rolled back and retried once, both commit. | same | TC-E2-22 |
| 4 | Tests: RETURN movement (adds to the batch's home bin; another bin → 400); NFR1 SKU lookup timing (200 requests, p95 < 300 ms). | same | TC-E2-21, TC-E2-25 |
| 12 | `stock_ledger` is append-only in the database: triggers reject UPDATE and DELETE (SQLSTATE 45000); corrections are new ADJUSTMENT rows. | `database/audit_triggers.sql` | TC-E2-24 |
| 18 | Test: bin at 490/500, 5 parallel put-aways of +5 → exactly 2 succeed, bin ends at 500/500. | `backend/tests/e2-feedback.test.js` | TC-E2-20 |
| 19, 31, 39 (server side) | Retry hardening: `innodb_lock_wait_timeout` 3 s; full-jitter exponential backoff `random(0, min(400, 25·2^n))` ms between the 3 attempts; pool `queueLimit` (200); when retries run out or the pool queue is full the API returns **503** with `Retry-After: 1` and `retryable: true`, and the client retries with the same idempotency key. | `backend/db/init.js`, `backend/server.js` | TC-E2-23 |
| 32 | A replayed request that gets 409 with the original result is shown as success in the stock movement dialog. | `frontend/src/components/StockMovementModal.jsx` | manual (one-line change) |
| — (request) | Demo data comes from the Kaggle *Grocery Inventory and Sales Dataset* (990 rows → 990 products, 7 categories, 350 suppliers, 657 stocked batches, 89 bins) instead of hand-written rows; 8 obvious data errors cleaned (wrong/blank category, 5× price outliers). The KPI run measures on this data; the tests keep a fixed fixture so their expected quantities stay known. | `backend/scripts/import-kaggle.js`, `database/kaggle/`, `database/data.sql`, `database/test_fixture.sql` | `npm run seed:kaggle`; `tests/results/kpi.json` |

## Decided, not changed

- **13 — remove `backend/data/warehouse.db`:** the file is not tracked by git (it is
  ignored), so it never reaches the repository; it can be deleted locally.
- **16 — FEFO at commit in E2:** not enforced for manual movements. FEFO is applied
  where stock is allocated (E3 `lockFreeBatchesFEFO`); manual stock-outs by a
  MANAGER/DISPATCH user may need a specific batch (damage, recall). Documented decision.
- **Item 8/S1 Q9 — `batch_balance` table (10, 17, 27):** with item 23 the batch sum is
  read under lock, which closes the race the mentor described. A materialised
  `batch_balance` table would make that read O(1) instead of a ledger scan, and is
  the next step if the ledger grows large (see the EXPLAIN plan for `idx_ledger_batch`).

## Still design / documentation items (owners as in the feedback)

20, 24, 40 (k6 load test and the 100 movements/s target) · 21, 28 (dispatch and
PARTIALLY_PUT_AWAY recovery) · 22, 34 (payload hash, UUID v7 keys) · 25, 37 (PO/ASN/GRN
state machine detail) · 26, 27 (volume/weight, multi-bin batches) · 29, 30 (quarantine
bins) · 33 (EXPLAIN screenshot, 1M-row benchmark) · 35, 36 (E3 allocation rules,
anti-starvation aging) · 38 (global lock order in the E2 README) · 39 client side
(axios interceptor).
