# Defect log — Sprint 3 (integration, system and KPI testing)

Every defect below was found by a test in this repo. Each one has: the failing
observation, the root cause, the fix, and the retest that now passes. The
retests stay in the suite, so they act as regression tests.

Environments:
- Defects were found in the development sandbox (Linux, 2 vCPU, 7.8 GB RAM,
  Node 22, MariaDB 10.11).
- Final retest on the team Mac's Linux VM (Ubuntu 22.04 arm64, 4 vCPU,
  3.9 GB, Node 22) against **MySQL 8.0.46**, the database the project targets:
  `npm test` 77/77 (after the mentor-feedback tests TC-E2-19..25), system
  tests 5/5 on repeated runs. `npm run kpi` now measures on the Kaggle demo data
  (990 products + 500 load items): NFR1 worst p95 127 ms / max 163 ms (full
  product list; stock queries p95 <= 25 ms), NFR2 0 mismatches in 3 runs.
  Earlier, on the 25-product fixture: worst max 59 ms (MySQL 8.0.46) and 109 ms
  (MariaDB 10.6.23), same pass/fail results.
Test databases are `<DB_NAME>_test`, rebuilt per test file.

| ID | Found by | Severity | Engine(s) | Status |
|---|---|---|---|---|
| DEF-S3-01 | TC-E3-08 (first run) | High | E1 interface / E3 | Fixed, retested |
| DEF-S3-02 | TC-SYS-02 | High | E1 interface / E2 / E3 | Fixed, retested |
| DEF-S3-03 | TC-SYS-04 | Medium | E3 | Fixed, retested |
| DEF-S3-04 | KPI-NFR2 run 1 | Critical (breaks NFR2) | db layer / E2 / E3 | Fixed, retested; TC-SYS-05 added |
| DEF-S3-05 | UI walkthrough (headless Chrome) | Medium | Frontend (E4 Reports page) | Fixed, retested |
| DEF-S3-06 | AI Mentor review (items 1, 23) | High | E1 interface / E2 | Fixed, retested (TC-E2-19) |
| DEF-S3-07 | AI Mentor review (item 32) | Low | Frontend (stock movement dialog) | Fixed |
| DEF-S3-08 | `npm test` on Node 22 | Medium | Build / test script | Fixed, retested |

---

## DEF-S3-01 — Releasing a reservation fails with a CHECK violation

- **Observed:** first run of `tests/e3-orders.test.js`: 6 of 16 tests failed.
  Every path that releases stock (pick short, cancel, dispatch) threw
  `Check constraint 'chk_resv_qty' is violated`.
- **Root cause:** `changeReservation` used
  `INSERT ... ON DUPLICATE KEY UPDATE reserved_qty = reserved_qty + ?` for
  both directions. With a negative delta the INSERT row itself
  (`reserved_qty = -n`) fails the CHECK before the UPDATE branch runs.
- **Fix:** `engines/e1-inventory/interface.js` — positive delta upserts;
  zero/negative delta is a plain `UPDATE ... WHERE batch_id AND bin_id`
  that must affect exactly one row, otherwise it throws.
- **Retest:** `tests/e3-orders.test.js` 16/16 pass.

## DEF-S3-02 — Deadlocks between order allocation and stock transactions

- **Observed:** TC-SYS-02 (40 concurrent mixed operations): status counts
  `200: 33, 409: 5, 500: 2`; the two 500s were `ER_LOCK_DEADLOCK`.
- **Root cause (from `SHOW ENGINE INNODB STATUS`):** E3 allocation locked
  `stock_balance` rows first; its following `INSERT INTO pick_lists` takes
  a shared FK lock on the `bins` row. E2 locks `bins` first, then
  `stock_balance`. Opposite lock order → deadlock (trx 2902 waiting in
  `INSERT IGNORE stock_balance`, trx 2857 waiting for an S lock on `bins`
  from `INSERT pick_lists`).
- **Fix:** `lockFreeBatchesFEFO` now reads candidate bin ids, locks the
  `bins` rows in ascending order `FOR UPDATE`, and only then locks the
  `stock_balance` rows in ascending order — the same order E2 uses.
- **Retest:** TC-SYS-02 three runs in a row: `200: 35, 409: 5`, 0 server
  errors, all invariants 0.

## DEF-S3-03 — Two queue workers: the second gets 404 although orders are waiting

- **Observed:** TC-SYS-04: two `POST /api/orders/process-next` at the same
  time returned `[200, 404]` (orders `['WORKER-A', None]`).
- **Root cause:** `ORDER BY priority DESC, created_at, order_id LIMIT 1
  FOR UPDATE SKIP LOCKED` is executed with a filesort, so InnoDB locks every
  row it reads, not only the one returned. Worker 2 skipped all of them.
- **Fix:** `processNext` reads up to 50 candidates **without** locks in
  queue order, then tries each one by primary key with
  `FOR UPDATE SKIP LOCKED` and takes the first it gets.
- **Retest:** `tests/system.test.js` TC-SYS-04 passes in three runs in a row.

## DEF-S3-04 — A stock-out can take stock that an allocation reserved at the same moment

- **Observed:** first `npm run kpi` (`docs/evidence/kpi-before-fix-DEF-S3-04.json`):
  NFR2 runs 1 and 3 ended with 2 and 3 balances where `reserved_qty >
  available_qty` — reserved stock had been sold by a manual stock-out.
  Ledger/balance/bin-fill sums still matched; only the reservation rule broke.
- **Root cause:** MySQL's default isolation is REPEATABLE READ. A plain
  `SELECT` inside a transaction reads from the snapshot taken at its first
  read. E2 locked the balance row (`FOR UPDATE` reads latest), but its check
  of `batch_reservations` was a plain read from the older snapshot, so a
  reservation committed while E2 waited for the lock was invisible.
- **Fix:** `db/init.js` `withTransaction` runs every engine transaction at
  READ COMMITTED, so every read after a lock sees the latest committed data.
- **Retest:**
  - New TC-SYS-05: 8 rounds of 1 allocation (30 units) racing 6 stock-outs
    (3 units each) on a 30-unit batch. With the fix line removed: 8/8 rounds
    violate (`available 12, reserved 30`). With the fix: 0 violations.
  - `npm run kpi`: NFR2 0 mismatches in all 3 runs; full `npm test` 70/70.

## DEF-S3-05 — Reports page goes blank when switching from Alerts to Orders

- **Observed:** scripted UI walkthrough (headless Chrome, manager login):
  after clicking the *Orders* tab the whole page rendered empty and the next
  step (*Audit trail* button) timed out.
- **Root cause:** `Reports.jsx` kept one `data` state for every tab. On the
  click React rendered the Orders layout with the previous tab's alert list
  (`data.summary` undefined) before the new request finished → render error.
- **Fix:** the page stores `{ tab, data }` and only uses data that belongs to
  the tab being shown; otherwise it shows *Loading...*.
- **Retest:** walkthrough re-run end to end (receiving → order → dispatch →
  every report tab → order-role login): 0 console errors. Screenshots in
  `docs/evidence/ui/`.

## DEF-S3-06 — Batch-quantity check was a plain (non-locking) read

- **Found by:** AI Mentor review (S1 Q8, second S1 Q8/Q9, items 1 and 23).
- **Observed:** `getBatchStockInBin` summed the batch's ledger rows with a plain
  `SELECT`, i.e. a consistent read, while the write that it guards came later
  in the same transaction. The bin row lock taken first serialised E2 writers in
  practice, but the guard itself did not hold a lock on what it checked.
- **Fix:** the batch sum and the batch reservation are read with `FOR UPDATE`
  (same lock order: bins → stock_balance → batch ledger rows).
- **Retest:** TC-E2-19 (two batches in one bin, 8 parallel dispatches of the
  same batch → exactly 3 of 8 succeed, other batch untouched); full `npm test`
  77/77 on MySQL 8.0.46.

## DEF-S3-07 — Retried request that already committed shows an error in the UI

- **Found by:** AI Mentor review (Review prep Q9, item 32).
- **Observed:** a retry that gets `409` with `original` (the first request had
  committed) was shown as "Stock movement failed".
- **Fix:** `StockMovementModal.jsx` treats `409` + `original` as success.

## DEF-S3-08 — `npm test` fails on Node 22

- **Observed:** after the launcher commit `9731197`, `npm test` ran
  `node --test … tests`; Node 22 treats `tests` as a file and fails with
  `Cannot find module …/tests` (0 tests run).
- **Fix:** `node --test --test-concurrency=1` with no path: Node finds
  `tests/*.test.js` itself on every version and OS.
- **Retest:** `npm test` 77/77.

