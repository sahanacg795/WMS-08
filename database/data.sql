-- ====================================================================
-- Hubballi Grocery WMS - MySQL Seed Data (GENERATED - do not edit by hand)
-- Source: backend/scripts/generate-seed.js   Regenerate: npm run seed:generate
-- Opening stock is loaded as STOCK_IN ledger rows (reference_type OPENING);
-- stock_balance and bins.current_fill are derived from those rows.
-- Expiry dates are relative to the seeding day.
-- Demo logins: <username> / <username>123 for admin, manager, receiving,
-- warehouse, order, dispatch.
-- ====================================================================

-- 1. Users (bcrypt password hashes)
INSERT INTO users (user_id, username, email, password_hash, role, full_name) VALUES
(1, 'admin', 'admin@hubballiwms.in', '$2a$10$EgpFld7DxRynSeNrdOKTvehuY03xw1H92YTxaYrGUV2RtWWLiE6ua', 'ADMIN', 'Admin'),
(2, 'manager', 'manager@hubballiwms.in', '$2a$10$8Ga85Pauf.pi7NzYH5qT4.YBbym0vxg.Bx385uNDc9sG8EeCLCNb.', 'MANAGER', 'Manager'),
(3, 'receiving', 'receiving@hubballiwms.in', '$2a$10$pv9L87kt3IjPkKrEolY1kOu3mNBqyae/7oaqdQF1VPXkLf5KB2SFG', 'RECEIVING', 'Receiving Staff'),
(4, 'warehouse', 'warehouse@hubballiwms.in', '$2a$10$gpfV6yX/Zshe4PXDMPmpue2NoL4BQ.VYQc2RfWdYQsTzb1uZitZvW', 'WAREHOUSE', 'Warehouse Staff'),
(5, 'order', 'order@hubballiwms.in', '$2a$10$tQcZapFklHGc8MQA.L8lh.bOE3vFQYrPR2Esd93j1RrOzeqIXdJWS', 'ORDER', 'Order Staff'),
(6, 'dispatch', 'dispatch@hubballiwms.in', '$2a$10$vJ0uPWnvK9if.i0XRLnPYubwxQdQ.Hq12MAU.2YIfDBd3LYud.rDC', 'DISPATCH', 'Dispatch Staff');

-- 2. Categories
INSERT INTO categories (category_id, name, description) VALUES
(1, 'Staples & Grains', 'Rice, wheat atta, jowar, rava, sugar & salt'),
(2, 'Pulses & Spices', 'Tur, moong & chana dal, Byadgi chilli, turmeric & masalas'),
(3, 'Edible Oils & Ghee', 'Groundnut, sunflower & mustard oil, ghee'),
(4, 'Dairy & Eggs', 'Milk, curd, paneer, butter & eggs (chilled)'),
(5, 'Fruits & Vegetables', 'Fresh produce from Hubballi APMC (perishable)'),
(6, 'Beverages', 'Tea, coffee, juices & packaged water'),
(7, 'Packaged Foods & Snacks', 'Biscuits, namkeen, noodles, ready-to-eat'),
(8, 'Frozen Foods', 'Frozen peas, sweet corn & frozen snacks');

-- 2b. Suppliers (FR4 receiving)
INSERT INTO suppliers (supplier_id, name, contact) VALUES
(1, 'Hubballi APMC Traders', 'apmc-traders@example.in'),
(2, 'Dharwad Dairy Co-operative', 'dairy-coop@example.in'),
(3, 'Karnataka Foods Distributors', 'kfd@example.in');

-- 3. Bins (current_fill derived from the opening ledger rows below)
INSERT INTO bins (bin_id, location_code, zone_name, storage_type, capacity, current_fill) VALUES
(1, 'DRY-A-01', 'Dry Store A - Bay 1', 'AMBIENT', 500, 140),
(2, 'DRY-A-02', 'Dry Store A - Bay 2', 'AMBIENT', 500, 95),
(3, 'DRY-A-03', 'Dry Store A - Bay 3', 'AMBIENT', 500, 22),
(4, 'DRY-A-04', 'Dry Store A - Bay 4', 'AMBIENT', 500, 60),
(5, 'DRY-A-05', 'Dry Store A - Bay 5 (spare)', 'AMBIENT', 500, 0),
(6, 'DRY-B-01', 'Dry Store B - Bay 1', 'AMBIENT', 500, 75),
(7, 'DRY-B-02', 'Dry Store B - Bay 2', 'AMBIENT', 500, 0),
(8, 'DRY-B-03', 'Dry Store B - Bay 3', 'AMBIENT', 500, 210),
(9, 'DRY-B-04', 'Dry Store B - Bay 4', 'AMBIENT', 500, 180),
(10, 'DRY-C-01', 'Dry Store C - Bay 1', 'AMBIENT', 600, 85),
(11, 'DRY-C-02', 'Dry Store C - Bay 2', 'AMBIENT', 600, 420),
(12, 'DRY-C-03', 'Dry Store C - Bay 3', 'AMBIENT', 600, 48),
(13, 'DRY-D-01', 'Dry Store D - Bay 1', 'AMBIENT', 400, 130),
(14, 'DRY-D-02', 'Dry Store D - Bay 2', 'AMBIENT', 400, 90),
(15, 'DRY-D-03', 'Dry Store D - Bay 3', 'AMBIENT', 400, 260),
(16, 'DRY-E-01', 'Dry Store E - Bay 1', 'AMBIENT', 300, 70),
(17, 'DRY-E-02', 'Dry Store E - Bay 2', 'AMBIENT', 300, 38),
(18, 'COLD-R1', 'Cold Room - Rack 1', 'CHILLED', 1000, 700),
(19, 'COLD-R2', 'Cold Room - Rack 2', 'CHILLED', 1000, 230),
(20, 'COLD-R3', 'Cold Room - Rack 3', 'CHILLED', 1000, 40),
(21, 'COLD-R4', 'Cold Room - Rack 4', 'CHILLED', 1000, 12),
(22, 'COLD-R5', 'Cold Room - Rack 5', 'CHILLED', 1000, 900),
(23, 'COLD-R6', 'Cold Room - Rack 6', 'CHILLED', 1000, 180),
(24, 'COLD-R7', 'Cold Room - Rack 7', 'CHILLED', 1000, 120),
(25, 'COLD-R8', 'Cold Room - Rack 8 (spare)', 'CHILLED', 1000, 0),
(26, 'FRZ-R1', 'Freezer - Rack 1', 'FROZEN', 300, 110),
(27, 'FRZ-R2', 'Freezer - Rack 2', 'FROZEN', 300, 65),
(28, 'FRZ-R3', 'Freezer - Rack 3 (spare)', 'FROZEN', 300, 0);

-- 4. Products (master data only - no stock quantity)
INSERT INTO products (product_id, sku, name, description, category_id, unit, price, reorder_level, is_perishable, storage_type) VALUES
(1, 'GRO-STA-001', 'Sona Masoori Rice', 'Raw rice, 25 kg bag', 1, 'bag', 1450.00, 40, 0, 'AMBIENT'),
(2, 'GRO-STA-002', 'Wheat Atta', 'Whole wheat flour, 10 kg bag', 1, 'bag', 420.00, 30, 0, 'AMBIENT'),
(3, 'GRO-STA-003', 'Jowar Grain', 'Local sorghum, sun-dried, 25 kg bag', 1, 'bag', 980.00, 25, 0, 'AMBIENT'),
(4, 'GRO-STA-004', 'Sugar', 'Refined sugar, 50 kg bag', 1, 'bag', 2150.00, 15, 0, 'AMBIENT'),
(5, 'GRO-PUL-001', 'Tur Dal', 'Polished pigeon pea, 25 kg bag', 2, 'bag', 3600.00, 20, 0, 'AMBIENT'),
(6, 'GRO-PUL-002', 'Moong Dal', 'Split yellow moong, 25 kg bag', 2, 'bag', 3250.00, 15, 0, 'AMBIENT'),
(7, 'GRO-PUL-003', 'Byadgi Chilli Powder', 'Byadgi variety, 1 kg pack', 2, 'pack', 320.00, 50, 0, 'AMBIENT'),
(8, 'GRO-PUL-004', 'Turmeric Powder', '500 g pack', 2, 'pack', 95.00, 50, 0, 'AMBIENT'),
(9, 'GRO-OIL-001', 'Groundnut Oil', 'Filtered, 15 L tin', 3, 'tin', 2350.00, 25, 0, 'AMBIENT'),
(10, 'GRO-OIL-002', 'Sunflower Oil', 'Refined, 1 L pouch', 3, 'pouch', 145.00, 100, 0, 'AMBIENT'),
(11, 'GRO-OIL-003', 'Cow Ghee', '1 L jar', 3, 'jar', 610.00, 20, 0, 'AMBIENT'),
(12, 'GRO-DAI-001', 'Toned Milk 500 ml', 'Pasteurised toned milk, 500 ml pouch', 4, 'pouch', 26.00, 100, 1, 'CHILLED'),
(13, 'GRO-DAI-002', 'Curd 400 g', 'Set curd cup', 4, 'cup', 35.00, 60, 1, 'CHILLED'),
(14, 'GRO-DAI-003', 'Paneer 200 g', 'Fresh paneer block', 4, 'pack', 90.00, 30, 1, 'CHILLED'),
(15, 'GRO-DAI-004', 'Eggs (Tray of 30)', 'Farm eggs', 4, 'tray', 195.00, 20, 1, 'CHILLED'),
(16, 'GRO-FNV-001', 'Onion', 'Hubballi APMC, graded, per kg', 5, 'kg', 32.00, 300, 1, 'CHILLED'),
(17, 'GRO-FNV-002', 'Tomato', 'Hybrid, per kg', 5, 'kg', 28.00, 200, 1, 'CHILLED'),
(18, 'GRO-FNV-003', 'Banana (Yelakki)', 'Per dozen', 5, 'dozen', 60.00, 50, 1, 'CHILLED'),
(19, 'GRO-BEV-001', 'Tea Powder', 'CTC dust, 1 kg pack', 6, 'pack', 480.00, 40, 0, 'AMBIENT'),
(20, 'GRO-BEV-002', 'Filter Coffee Powder', 'Coffee-chicory blend, 500 g', 6, 'pack', 290.00, 30, 0, 'AMBIENT'),
(21, 'GRO-BEV-003', 'Packaged Drinking Water', '1 L bottle, case of 12', 6, 'box', 180.00, 80, 0, 'AMBIENT'),
(22, 'GRO-PKF-001', 'Glucose Biscuits', 'Carton of 48 packs', 7, 'box', 480.00, 25, 0, 'AMBIENT'),
(23, 'GRO-PKF-002', 'Instant Noodles', 'Carton of 96 packs', 7, 'box', 1150.00, 15, 0, 'AMBIENT'),
(24, 'GRO-FRZ-001', 'Frozen Green Peas', '1 kg pack', 8, 'pack', 160.00, 40, 1, 'FROZEN'),
(25, 'GRO-FRZ-002', 'Frozen Sweet Corn', '1 kg pack', 8, 'pack', 175.00, 30, 1, 'FROZEN');

-- 5. Batches
INSERT INTO batches (batch_id, product_id, batch_number, manufacture_date, expiry_date, bin_id) VALUES
(1, 1, 'B-RICE-1102', DATE_SUB(CURDATE(), INTERVAL 20 DAY), DATE_ADD(CURDATE(), INTERVAL 300 DAY), 1),
(2, 2, 'B-ATTA-0911', DATE_SUB(CURDATE(), INTERVAL 20 DAY), DATE_ADD(CURDATE(), INTERVAL 75 DAY), 2),
(3, 3, 'B-JOW-0822', DATE_SUB(CURDATE(), INTERVAL 20 DAY), DATE_ADD(CURDATE(), INTERVAL 180 DAY), 3),
(4, 4, 'B-SUG-1015', DATE_SUB(CURDATE(), INTERVAL 30 DAY), NULL, 4),
(5, 5, 'B-TUR-1020', DATE_SUB(CURDATE(), INTERVAL 20 DAY), DATE_ADD(CURDATE(), INTERVAL 240 DAY), 6),
(6, 7, 'B-CHP-1101', DATE_SUB(CURDATE(), INTERVAL 20 DAY), DATE_ADD(CURDATE(), INTERVAL 150 DAY), 8),
(7, 8, 'B-TRM-1005', DATE_SUB(CURDATE(), INTERVAL 20 DAY), DATE_ADD(CURDATE(), INTERVAL 220 DAY), 9),
(8, 9, 'B-GNO-1012', DATE_SUB(CURDATE(), INTERVAL 20 DAY), DATE_ADD(CURDATE(), INTERVAL 160 DAY), 10),
(9, 10, 'B-SFO-1018', DATE_SUB(CURDATE(), INTERVAL 20 DAY), DATE_ADD(CURDATE(), INTERVAL 170 DAY), 11),
(10, 11, 'B-GHE-0925', DATE_SUB(CURDATE(), INTERVAL 20 DAY), DATE_ADD(CURDATE(), INTERVAL 25 DAY), 12),
(11, 12, 'B-MLK-1116A', DATE_SUB(CURDATE(), INTERVAL 6 DAY), DATE_ADD(CURDATE(), INTERVAL 1 DAY), 18),
(12, 12, 'B-MLK-1117B', DATE_SUB(CURDATE(), INTERVAL 4 DAY), DATE_ADD(CURDATE(), INTERVAL 3 DAY), 18),
(13, 13, 'B-CRD-1115', DATE_SUB(CURDATE(), INTERVAL 8 DAY), DATE_SUB(CURDATE(), INTERVAL 1 DAY), 19),
(14, 13, 'B-CRD-1118', DATE_SUB(CURDATE(), INTERVAL 1 DAY), DATE_ADD(CURDATE(), INTERVAL 6 DAY), 19),
(15, 14, 'B-PNR-1114', DATE_SUB(CURDATE(), INTERVAL 2 DAY), DATE_ADD(CURDATE(), INTERVAL 5 DAY), 20),
(16, 15, 'B-EGG-1113', DATE_SUB(CURDATE(), INTERVAL 1 DAY), DATE_ADD(CURDATE(), INTERVAL 12 DAY), 21),
(17, 16, 'B-ONI-1116', DATE_SUB(CURDATE(), INTERVAL 1 DAY), DATE_ADD(CURDATE(), INTERVAL 20 DAY), 22),
(18, 17, 'B-TOM-1117', DATE_SUB(CURDATE(), INTERVAL 3 DAY), DATE_ADD(CURDATE(), INTERVAL 4 DAY), 23),
(19, 18, 'B-BAN-1116', DATE_SUB(CURDATE(), INTERVAL 4 DAY), DATE_ADD(CURDATE(), INTERVAL 3 DAY), 24),
(20, 19, 'B-TEA-1001', DATE_SUB(CURDATE(), INTERVAL 20 DAY), DATE_ADD(CURDATE(), INTERVAL 330 DAY), 13),
(21, 20, 'B-COF-1008', DATE_SUB(CURDATE(), INTERVAL 20 DAY), DATE_ADD(CURDATE(), INTERVAL 120 DAY), 14),
(22, 21, 'B-WTR-1110', DATE_SUB(CURDATE(), INTERVAL 20 DAY), DATE_ADD(CURDATE(), INTERVAL 170 DAY), 15),
(23, 22, 'B-BIS-1020', DATE_SUB(CURDATE(), INTERVAL 20 DAY), DATE_ADD(CURDATE(), INTERVAL 110 DAY), 16),
(24, 23, 'B-NDL-1012', DATE_SUB(CURDATE(), INTERVAL 20 DAY), DATE_ADD(CURDATE(), INTERVAL 190 DAY), 17),
(25, 24, 'B-PEA-1030', DATE_SUB(CURDATE(), INTERVAL 1 DAY), DATE_ADD(CURDATE(), INTERVAL 260 DAY), 26),
(26, 25, 'B-CRN-1028', DATE_SUB(CURDATE(), INTERVAL 1 DAY), DATE_ADD(CURDATE(), INTERVAL 250 DAY), 27);

-- 6. Opening stock ledger (STOCK_IN)
INSERT INTO stock_ledger (ledger_id, product_id, bin_id, batch_id, transaction_type, quantity, balance_after, reference_type, reference_id, reason, idempotency_key, user_id) VALUES
(1, 1, 1, 1, 'STOCK_IN', 140, 140, 'OPENING', 'B-RICE-1102', 'Opening stock', 'seed-opening-1', 3),
(2, 2, 2, 2, 'STOCK_IN', 95, 95, 'OPENING', 'B-ATTA-0911', 'Opening stock', 'seed-opening-2', 3),
(3, 3, 3, 3, 'STOCK_IN', 22, 22, 'OPENING', 'B-JOW-0822', 'Opening stock', 'seed-opening-3', 3),
(4, 4, 4, 4, 'STOCK_IN', 60, 60, 'OPENING', 'B-SUG-1015', 'Opening stock', 'seed-opening-4', 3),
(5, 5, 6, 5, 'STOCK_IN', 75, 75, 'OPENING', 'B-TUR-1020', 'Opening stock', 'seed-opening-5', 3),
(6, 7, 8, 6, 'STOCK_IN', 210, 210, 'OPENING', 'B-CHP-1101', 'Opening stock', 'seed-opening-6', 3),
(7, 8, 9, 7, 'STOCK_IN', 180, 180, 'OPENING', 'B-TRM-1005', 'Opening stock', 'seed-opening-7', 3),
(8, 9, 10, 8, 'STOCK_IN', 85, 85, 'OPENING', 'B-GNO-1012', 'Opening stock', 'seed-opening-8', 3),
(9, 10, 11, 9, 'STOCK_IN', 420, 420, 'OPENING', 'B-SFO-1018', 'Opening stock', 'seed-opening-9', 3),
(10, 11, 12, 10, 'STOCK_IN', 48, 48, 'OPENING', 'B-GHE-0925', 'Opening stock', 'seed-opening-10', 3),
(11, 12, 18, 11, 'STOCK_IN', 300, 300, 'OPENING', 'B-MLK-1116A', 'Opening stock', 'seed-opening-11', 3),
(12, 12, 18, 12, 'STOCK_IN', 400, 700, 'OPENING', 'B-MLK-1117B', 'Opening stock', 'seed-opening-12', 3),
(13, 13, 19, 13, 'STOCK_IN', 150, 150, 'OPENING', 'B-CRD-1115', 'Opening stock', 'seed-opening-13', 3),
(14, 13, 19, 14, 'STOCK_IN', 80, 230, 'OPENING', 'B-CRD-1118', 'Opening stock', 'seed-opening-14', 3),
(15, 14, 20, 15, 'STOCK_IN', 40, 40, 'OPENING', 'B-PNR-1114', 'Opening stock', 'seed-opening-15', 3),
(16, 15, 21, 16, 'STOCK_IN', 12, 12, 'OPENING', 'B-EGG-1113', 'Opening stock', 'seed-opening-16', 3),
(17, 16, 22, 17, 'STOCK_IN', 900, 900, 'OPENING', 'B-ONI-1116', 'Opening stock', 'seed-opening-17', 3),
(18, 17, 23, 18, 'STOCK_IN', 180, 180, 'OPENING', 'B-TOM-1117', 'Opening stock', 'seed-opening-18', 3),
(19, 18, 24, 19, 'STOCK_IN', 120, 120, 'OPENING', 'B-BAN-1116', 'Opening stock', 'seed-opening-19', 3),
(20, 19, 13, 20, 'STOCK_IN', 130, 130, 'OPENING', 'B-TEA-1001', 'Opening stock', 'seed-opening-20', 3),
(21, 20, 14, 21, 'STOCK_IN', 90, 90, 'OPENING', 'B-COF-1008', 'Opening stock', 'seed-opening-21', 3),
(22, 21, 15, 22, 'STOCK_IN', 260, 260, 'OPENING', 'B-WTR-1110', 'Opening stock', 'seed-opening-22', 3),
(23, 22, 16, 23, 'STOCK_IN', 70, 70, 'OPENING', 'B-BIS-1020', 'Opening stock', 'seed-opening-23', 3),
(24, 23, 17, 24, 'STOCK_IN', 38, 38, 'OPENING', 'B-NDL-1012', 'Opening stock', 'seed-opening-24', 3),
(25, 24, 26, 25, 'STOCK_IN', 110, 110, 'OPENING', 'B-PEA-1030', 'Opening stock', 'seed-opening-25', 3),
(26, 25, 27, 26, 'STOCK_IN', 65, 65, 'OPENING', 'B-CRN-1028', 'Opening stock', 'seed-opening-26', 3);

-- 7. Stock balance (sum of ledger rows per product + bin)
INSERT INTO stock_balance (product_id, bin_id, available_qty, reserved_qty) VALUES
(1, 1, 140, 0),
(2, 2, 95, 0),
(3, 3, 22, 0),
(4, 4, 60, 0),
(5, 6, 75, 0),
(7, 8, 210, 0),
(8, 9, 180, 0),
(9, 10, 85, 0),
(10, 11, 420, 0),
(11, 12, 48, 0),
(12, 18, 700, 0),
(13, 19, 230, 0),
(14, 20, 40, 0),
(15, 21, 12, 0),
(16, 22, 900, 0),
(17, 23, 180, 0),
(18, 24, 120, 0),
(19, 13, 130, 0),
(20, 14, 90, 0),
(21, 15, 260, 0),
(22, 16, 70, 0),
(23, 17, 38, 0),
(24, 26, 110, 0),
(25, 27, 65, 0);
