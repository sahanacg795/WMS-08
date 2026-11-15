-- ====================================================================
-- Hubballi Warehouse Management System (WMS) - MVP Phase 1 Seed Data
-- Commodities from APMC Hubballi, Tarihal Industrial Estate & Karnataka
-- ====================================================================

-- 1. Insert Default Users (Admin, Manager, Staff)
INSERT INTO users (id, username, email, password, role, full_name) VALUES
(1, 'admin',   'admin@hubballiwms.in',   'admin123',   'ADMIN',   'Admin'),
(2, 'manager', 'manager@hubballiwms.in', 'manager123', 'MANAGER', 'Manager'),
(3, 'staff',   'staff@hubballiwms.in',   'staff123',   'STAFF',   'Staff');

-- 2. Insert Categories
INSERT INTO categories (id, name, description) VALUES
(1, 'Agro & Spices', 'Agricultural commodities, Byadgi chillies, pulses, oilseeds & spices from Hubballi APMC'),
(2, 'Textiles & Cotton', 'Raw cotton bales, ginning fabric, jute packaging & handloom textiles'),
(3, 'Industrial & Tools', 'Machinery, induction motors, valves, fasteners & workshop tools from Tarihal'),
(4, 'Packaging & Storage', 'Heavy-duty gunny bags, corrugated cartons, pallet wraps & strapping rolls'),
(5, 'Electronics & Equipment', 'Warehouse scanners, weighing platforms, solar panels & electrical systems');

-- 3. Insert Products
INSERT INTO products (sku, name, description, price, quantity, min_stock_level, location, category_id) VALUES
-- Agro & Spices
('HUB-AGR-001', 'Byadgi Red Chilli (Dried)', 'Premium Byadgi variety, 50 kg bags, Grade A', 2850.00, 320, 50, 'Aisle A — Bay 1', 1),
('HUB-AGR-002', 'Tur Dal (Bulk)', 'Cleaned & polished pigeon pea, 25 kg bags', 5400.00, 180, 40, 'Aisle A — Bay 2', 1),
('HUB-AGR-003', 'Jowar Grain (Sorghum)', 'Local millet, sun-dried, 50 kg bags', 1950.00, 95, 30, 'Aisle A — Bay 3', 1),
('HUB-AGR-004', 'Groundnut Oil (Filtered)', 'Cold-pressed, 15L tin cans', 2100.00, 210, 60, 'Aisle A — Bay 4', 1),

-- Textiles & Cotton
('HUB-TEX-001', 'Raw Cotton Bales', 'Unprocessed cotton bales, 170 kg standard', 11500.00, 45, 15, 'Aisle B — Bay 1', 2),
('HUB-TEX-002', 'Cotton Ginning Fabric', 'Processed ginning output, per roll', 3200.00, 72, 20, 'Aisle B — Bay 2', 2),
('HUB-TEX-003', 'Jute Packaging Rolls', 'Heavy-duty jute, 100m rolls', 890.00, 150, 30, 'Aisle B — Bay 3', 2),

-- Industrial & Tools
('HUB-IND-001', 'Kirloskar Induction Motor 5HP', 'Three-phase, 1440 RPM, foot-mounted', 18500.00, 12, 5, 'Aisle C — Bay 1', 3),
('HUB-IND-002', 'Gate Valve 6" Cast Iron', 'Flanged, PN16 rated, IS standard', 4200.00, 38, 10, 'Aisle C — Bay 2', 3),
('HUB-IND-003', 'M12 Hex Bolt Set (100pc)', 'Grade 8.8 high-tensile, zinc-plated', 650.00, 240, 50, 'Aisle C — Bay 3', 3),

-- Packaging & Storage
('HUB-PKG-001', 'Heavy Duty Gunny Bags (50kg)', 'Reinforced jute, double-stitched', 85.00, 800, 200, 'Aisle D — Bay 1', 4),
('HUB-PKG-002', 'Corrugated Carton Boxes (Large)', '5-ply, 600x400x400mm, brown kraft', 62.00, 520, 100, 'Aisle D — Bay 2', 4),
('HUB-PKG-003', 'Pallet Stretch Wrap 20"', 'Machine-grade LLDPE, 300m rolls', 480.00, 65, 15, 'Aisle D — Bay 3', 4),

-- Electronics & Equipment
('HUB-ELC-001', 'Digital Weighing Platform 500kg', 'Stainless steel, RS232 output, NABL calibrated', 24000.00, 8, 3, 'Aisle E — Bay 1', 5),
('HUB-ELC-002', 'Handheld Barcode Scanner', 'USB/Wireless, 1D/2D, rugged IP54', 3800.00, 18, 5, 'Aisle E — Bay 2', 5),
('HUB-ELC-003', 'Solar Panel 400W Mono', 'Half-cut cells, 25-year warranty, BIS approved', 15200.00, 22, 5, 'Aisle E — Bay 3', 5);
