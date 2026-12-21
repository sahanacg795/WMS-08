# Kaggle source data

`database/data.sql` (the data the app starts with) is built from the Kaggle
**Grocery Inventory and Sales Dataset**:
https://www.kaggle.com/datasets/salahuddinahmedshuvo/grocery-inventory-and-sales-dataset

1. Download the dataset from Kaggle (needs a free Kaggle account) and unzip it.
2. Put the CSV in this folder.
3. Build the seed and reload your working database:

   ```bash
   npm run seed:kaggle --prefix backend
   npm run db:reset --prefix backend
   ```

The importer (`backend/scripts/import-kaggle.js`) documents every mapping
decision at the top of the file: SKU `KG-<Product_ID>`, storage type from the
category, USD prices converted to INR, one batch per row, received and expiry
dates shifted separately (receipts end today, about 10% of batches start
expired), obvious category and price errors cleaned, and bins generated per
storage type. Check the dataset's licence on its Kaggle page
before redistributing the CSV.
