-- AlterTable
ALTER TABLE "stock_document_lines" ADD COLUMN "location_id" TEXT;

-- AlterTable
ALTER TABLE "inventory_transactions" ADD COLUMN "location_id" TEXT;

-- CreateTable
CREATE TABLE "inventory_location_balances" (
    "id" TEXT NOT NULL,
    "warehouse_id" TEXT NOT NULL,
    "location_id" TEXT NOT NULL,
    "item_id" TEXT NOT NULL,
    "on_hand" DECIMAL(65,30) NOT NULL DEFAULT 0,

    CONSTRAINT "inventory_location_balances_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "inventory_location_balances_warehouse_id_item_id_idx" ON "inventory_location_balances"("warehouse_id", "item_id");

-- CreateIndex
CREATE UNIQUE INDEX "inventory_location_balances_location_id_item_id_key" ON "inventory_location_balances"("location_id", "item_id");

-- CreateIndex
CREATE INDEX "stock_document_lines_location_id_idx" ON "stock_document_lines"("location_id");

-- CreateIndex
CREATE INDEX "inventory_transactions_location_id_idx" ON "inventory_transactions"("location_id");

-- AddForeignKey
ALTER TABLE "inventory_location_balances" ADD CONSTRAINT "inventory_location_balances_warehouse_id_fkey" FOREIGN KEY ("warehouse_id") REFERENCES "warehouses"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inventory_location_balances" ADD CONSTRAINT "inventory_location_balances_location_id_fkey" FOREIGN KEY ("location_id") REFERENCES "warehouse_locations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inventory_location_balances" ADD CONSTRAINT "inventory_location_balances_item_id_fkey" FOREIGN KEY ("item_id") REFERENCES "items"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_document_lines" ADD CONSTRAINT "stock_document_lines_location_id_fkey" FOREIGN KEY ("location_id") REFERENCES "warehouse_locations"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inventory_transactions" ADD CONSTRAINT "inventory_transactions_location_id_fkey" FOREIGN KEY ("location_id") REFERENCES "warehouse_locations"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- 每仓补 DEFAULT 库位（尚无时）；默认库位用 floor_pallet，以 code=DEFAULT 识别
INSERT INTO "warehouse_locations" ("id", "warehouse_id", "code", "kind", "x", "y", "width", "height")
SELECT
  md5(random()::text || clock_timestamp()::text || w.id),
  w.id,
  'DEFAULT',
  'floor_pallet',
  0,
  0,
  40,
  40
FROM "warehouses" w
WHERE NOT EXISTS (
  SELECT 1 FROM "warehouse_locations" loc
  WHERE loc.warehouse_id = w.id AND loc.code = 'DEFAULT'
);

-- 现有仓级现存灌入默认库位
INSERT INTO "inventory_location_balances" ("id", "warehouse_id", "location_id", "item_id", "on_hand")
SELECT
  md5(random()::text || clock_timestamp()::text || b.id),
  b.warehouse_id,
  loc.id,
  b.item_id,
  b.on_hand
FROM "inventory_balances" b
JOIN "warehouse_locations" loc ON loc.warehouse_id = b.warehouse_id AND loc.code = 'DEFAULT'
WHERE b.on_hand <> 0
ON CONFLICT ("location_id", "item_id") DO UPDATE SET "on_hand" = EXCLUDED."on_hand";
