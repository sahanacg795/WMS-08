-- ====================================================================
-- Hubballi Grocery Warehouse Management System (WMS) - Seed Data
-- Grocery-only stock: staples, pulses, oils, dairy, produce, beverages,
-- packaged and frozen foods. Expiry dates are relative to the day the
-- database is seeded, so the expiry alerts always have something to show.
-- ====================================================================

-- 1. Default Users (Admin, Manager, Staff)
INSERT INTO users (id, username, email, password, role, full_name) VALUES
(1, 'admin',   'admin@hubballiwms.in',   'admin123',   'ADMIN',   'Admin'),
(2, 'manager', 'manager@hubballiwms.in', 'manager123', 'MANAGER', 'Manager'),
(3, 'staff',   'staff@hubballiwms.in',   'staff123',   'STAFF',   'Staff');

-- 2. Grocery Categories
INSERT INTO categories (id, name, description) VALUES
(1, 'Staples & Grains',       'Rice, wheat atta, jowar, rava, sugar & salt'),
(2, 'Pulses & Spices',        'Tur, moong & chana dal, Byadgi chilli, turmeric & masalas'),
(3, 'Edible Oils & Ghee',     'Groundnut, sunflower & mustard oil, ghee'),
(4, 'Dairy & Eggs',           'Milk, curd, paneer, butter & eggs (chilled)'),
(5, 'Fruits & Vegetables',    'Fresh produce from Hubballi APMC (perishable)'),
(6, 'Beverages',              'Tea, coffee, juices & packaged water'),
(7, 'Packaged Foods & Snacks','Biscuits, namkeen, noodles, ready-to-eat'),
(8, 'Frozen Foods',           'Frozen peas, sweet corn & frozen snacks');

-- 3. Grocery Products
-- Columns: sku, name, description, price (INR per unit), quantity, min_stock_level,
--          location, category_id, unit, batch_no, expiry_date, is_perishable, storage_type
INSERT INTO products (sku, name, description, price, quantity, min_stock_level, location, category_id, unit, batch_no, expiry_date, is_perishable, storage_type) VALUES
-- Staples & Grains (Dry Store A)
('GRO-STA-001', 'Sona Masoori Rice', 'Raw rice, 25 kg bag', 1450.00, 140, 40, 'Dry Store A - Bay 1', 1, 'bag', 'B-RICE-1102', date('now','+300 days'), 0, 'AMBIENT'),
('GRO-STA-002', 'Wheat Atta', 'Whole wheat flour, 10 kg bag', 420.00, 95, 30, 'Dry Store A - Bay 2', 1, 'bag', 'B-ATTA-0911', date('now','+75 days'), 0, 'AMBIENT'),
('GRO-STA-003', 'Jowar Grain', 'Local sorghum, sun-dried, 25 kg bag', 980.00, 22, 25, 'Dry Store A - Bay 3', 1, 'bag', 'B-JOW-0822', date('now','+180 days'), 0, 'AMBIENT'),
('GRO-STA-004', 'Sugar', 'Refined sugar, 50 kg bag', 2150.00, 60, 15, 'Dry Store A - Bay 4', 1, 'bag', 'B-SUG-1015', NULL, 0, 'AMBIENT'),

-- Pulses & Spices (Dry Store B)
('GRO-PUL-001', 'Tur Dal', 'Polished pigeon pea, 25 kg bag', 3600.00, 75, 20, 'Dry Store B - Bay 1', 2, 'bag', 'B-TUR-1020', date('now','+240 days'), 0, 'AMBIENT'),
('GRO-PUL-002', 'Moong Dal', 'Split yellow moong, 25 kg bag', 3250.00, 0, 15, 'Dry Store B - Bay 2', 2, 'bag', 'B-MNG-0930', date('now','+200 days'), 0, 'AMBIENT'),
('GRO-PUL-003', 'Byadgi Chilli Powder', 'Byadgi variety, 1 kg pack', 320.00, 210, 50, 'Dry Store B - Bay 3', 2, 'pack', 'B-CHP-1101', date('now','+150 days'), 0, 'AMBIENT'),
('GRO-PUL-004', 'Turmeric Powder', '500 g pack', 95.00, 180, 50, 'Dry Store B - Bay 4', 2, 'pack', 'B-TRM-1005', date('now','+220 days'), 0, 'AMBIENT'),

-- Edible Oils & Ghee (Dry Store C)
('GRO-OIL-001', 'Groundnut Oil', 'Filtered, 15 L tin', 2350.00, 85, 25, 'Dry Store C - Bay 1', 3, 'tin', 'B-GNO-1012', date('now','+160 days'), 0, 'AMBIENT'),
('GRO-OIL-002', 'Sunflower Oil', 'Refined, 1 L pouch', 145.00, 420, 100, 'Dry Store C - Bay 2', 3, 'pouch', 'B-SFO-1018', date('now','+170 days'), 0, 'AMBIENT'),
('GRO-OIL-003', 'Cow Ghee', '1 L jar', 610.00, 48, 20, 'Dry Store C - Bay 3', 3, 'jar', 'B-GHE-0925', date('now','+25 days'), 0, 'AMBIENT'),

-- Dairy & Eggs (Cold Room) - two milk batches to demo FEFO picking
('GRO-DAI-001', 'Toned Milk 500 ml (Batch A)', 'Pasteurised toned milk, 500 ml pouch', 26.00, 300, 100, 'Cold Room - Rack 1', 4, 'pouch', 'B-MLK-1116A', date('now','+1 days'), 1, 'CHILLED'),
('GRO-DAI-002', 'Toned Milk 500 ml (Batch B)', 'Pasteurised toned milk, 500 ml pouch', 26.00, 400, 100, 'Cold Room - Rack 1', 4, 'pouch', 'B-MLK-1117B', date('now','+3 days'), 1, 'CHILLED'),
('GRO-DAI-003', 'Curd 400 g', 'Set curd cup', 35.00, 150, 60, 'Cold Room - Rack 2', 4, 'cup', 'B-CRD-1115', date('now','-1 days'), 1, 'CHILLED'),
('GRO-DAI-004', 'Paneer 200 g', 'Fresh paneer block', 90.00, 40, 30, 'Cold Room - Rack 3', 4, 'pack', 'B-PNR-1114', date('now','+5 days'), 1, 'CHILLED'),
('GRO-DAI-005', 'Eggs (Tray of 30)', 'Farm eggs', 195.00, 12, 20, 'Cold Room - Rack 4', 4, 'tray', 'B-EGG-1113', date('now','+12 days'), 1, 'CHILLED'),

-- Fruits & Vegetables (Cold Room)
('GRO-FNV-001', 'Onion', 'Hubballi APMC, graded, per kg', 32.00, 900, 300, 'Cold Room - Rack 5', 5, 'kg', 'B-ONI-1116', date('now','+20 days'), 1, 'CHILLED'),
('GRO-FNV-002', 'Tomato', 'Hybrid, per kg', 28.00, 180, 200, 'Cold Room - Rack 6', 5, 'kg', 'B-TOM-1117', date('now','+4 days'), 1, 'CHILLED'),
('GRO-FNV-003', 'Banana (Yelakki)', 'Per dozen', 60.00, 120, 50, 'Cold Room - Rack 7', 5, 'dozen', 'B-BAN-1116', date('now','+3 days'), 1, 'CHILLED'),

-- Beverages (Dry Store D)
('GRO-BEV-001', 'Tea Powder', 'CTC dust, 1 kg pack', 480.00, 130, 40, 'Dry Store D - Bay 1', 6, 'pack', 'B-TEA-1001', date('now','+330 days'), 0, 'AMBIENT'),
('GRO-BEV-002', 'Filter Coffee Powder', 'Coffee-chicory blend, 500 g', 290.00, 90, 30, 'Dry Store D - Bay 2', 6, 'pack', 'B-COF-1008', date('now','+120 days'), 0, 'AMBIENT'),
('GRO-BEV-003', 'Packaged Drinking Water', '1 L bottle, case of 12', 180.00, 260, 80, 'Dry Store D - Bay 3', 6, 'box', 'B-WTR-1110', date('now','+170 days'), 0, 'AMBIENT'),

-- Packaged Foods & Snacks (Dry Store E)
('GRO-PKF-001', 'Glucose Biscuits', 'Carton of 48 packs', 480.00, 70, 25, 'Dry Store E - Bay 1', 7, 'box', 'B-BIS-1020', date('now','+110 days'), 0, 'AMBIENT'),
('GRO-PKF-002', 'Instant Noodles', 'Carton of 96 packs', 1150.00, 38, 15, 'Dry Store E - Bay 2', 7, 'box', 'B-NDL-1012', date('now','+190 days'), 0, 'AMBIENT'),

-- Frozen Foods (Freezer)
('GRO-FRZ-001', 'Frozen Green Peas', '1 kg pack', 160.00, 110, 40, 'Freezer - Rack 1', 8, 'pack', 'B-PEA-1030', date('now','+260 days'), 1, 'FROZEN'),
('GRO-FRZ-002', 'Frozen Sweet Corn', '1 kg pack', 175.00, 65, 30, 'Freezer - Rack 2', 8, 'pack', 'B-CRN-1028', date('now','+250 days'), 1, 'FROZEN');
