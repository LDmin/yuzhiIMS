-- AlterEnum
ALTER TYPE "DocSourceType" ADD VALUE IF NOT EXISTS 'stocktake';
ALTER TYPE "InvoiceStatus" ADD VALUE IF NOT EXISTS 'voided';

-- CreateEnum
CREATE TYPE "StocktakeStatus" AS ENUM ('draft', 'counting', 'posted', 'cancelled');
CREATE TYPE "PickStatus" AS ENUM ('open', 'done', 'cancelled');

-- AlterTable
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "can_approve" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE IF NOT EXISTS "stocktakes" (
    "id" TEXT NOT NULL,
    "doc_no" TEXT NOT NULL,
    "warehouse_id" TEXT NOT NULL,
    "status" "StocktakeStatus" NOT NULL DEFAULT 'draft',
    "note" TEXT,
    "created_by_id" TEXT,
    "posted_document_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "posted_at" TIMESTAMP(3),
    CONSTRAINT "stocktakes_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "stocktake_lines" (
    "id" TEXT NOT NULL,
    "stocktake_id" TEXT NOT NULL,
    "item_id" TEXT NOT NULL,
    "location_id" TEXT NOT NULL,
    "book_qty" DECIMAL(65,30) NOT NULL,
    "counted_qty" DECIMAL(65,30),
    "variance_qty" DECIMAL(65,30) NOT NULL DEFAULT 0,
    CONSTRAINT "stocktake_lines_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "audit_logs" (
    "id" TEXT NOT NULL,
    "actor_id" TEXT,
    "action" TEXT NOT NULL,
    "entity_type" TEXT NOT NULL,
    "entity_id" TEXT NOT NULL,
    "before" JSONB,
    "after" JSONB,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "audit_logs_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "pick_lists" (
    "id" TEXT NOT NULL,
    "sales_order_id" TEXT NOT NULL,
    "status" "PickStatus" NOT NULL DEFAULT 'open',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "pick_lists_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "pick_list_lines" (
    "id" TEXT NOT NULL,
    "pick_list_id" TEXT NOT NULL,
    "order_line_id" TEXT NOT NULL,
    "item_id" TEXT NOT NULL,
    "location_id" TEXT NOT NULL,
    "qty" DECIMAL(65,30) NOT NULL,
    CONSTRAINT "pick_list_lines_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "stocktakes_doc_no_key" ON "stocktakes"("doc_no");
CREATE UNIQUE INDEX IF NOT EXISTS "stocktakes_posted_document_id_key" ON "stocktakes"("posted_document_id");
CREATE INDEX IF NOT EXISTS "stocktakes_warehouse_id_created_at_idx" ON "stocktakes"("warehouse_id", "created_at");
CREATE INDEX IF NOT EXISTS "stocktake_lines_stocktake_id_idx" ON "stocktake_lines"("stocktake_id");
CREATE INDEX IF NOT EXISTS "audit_logs_entity_type_entity_id_idx" ON "audit_logs"("entity_type", "entity_id");
CREATE INDEX IF NOT EXISTS "audit_logs_created_at_idx" ON "audit_logs"("created_at");
CREATE UNIQUE INDEX IF NOT EXISTS "pick_lists_sales_order_id_key" ON "pick_lists"("sales_order_id");
CREATE INDEX IF NOT EXISTS "pick_list_lines_pick_list_id_idx" ON "pick_list_lines"("pick_list_id");

ALTER TABLE "stocktakes" DROP CONSTRAINT IF EXISTS "stocktakes_warehouse_id_fkey";
ALTER TABLE "stocktakes" ADD CONSTRAINT "stocktakes_warehouse_id_fkey" FOREIGN KEY ("warehouse_id") REFERENCES "warehouses"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "stocktakes" DROP CONSTRAINT IF EXISTS "stocktakes_created_by_id_fkey";
ALTER TABLE "stocktakes" ADD CONSTRAINT "stocktakes_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "stocktakes" DROP CONSTRAINT IF EXISTS "stocktakes_posted_document_id_fkey";
ALTER TABLE "stocktakes" ADD CONSTRAINT "stocktakes_posted_document_id_fkey" FOREIGN KEY ("posted_document_id") REFERENCES "stock_documents"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "stocktake_lines" DROP CONSTRAINT IF EXISTS "stocktake_lines_stocktake_id_fkey";
ALTER TABLE "stocktake_lines" ADD CONSTRAINT "stocktake_lines_stocktake_id_fkey" FOREIGN KEY ("stocktake_id") REFERENCES "stocktakes"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "stocktake_lines" DROP CONSTRAINT IF EXISTS "stocktake_lines_item_id_fkey";
ALTER TABLE "stocktake_lines" ADD CONSTRAINT "stocktake_lines_item_id_fkey" FOREIGN KEY ("item_id") REFERENCES "items"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "stocktake_lines" DROP CONSTRAINT IF EXISTS "stocktake_lines_location_id_fkey";
ALTER TABLE "stocktake_lines" ADD CONSTRAINT "stocktake_lines_location_id_fkey" FOREIGN KEY ("location_id") REFERENCES "warehouse_locations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "audit_logs" DROP CONSTRAINT IF EXISTS "audit_logs_actor_id_fkey";
ALTER TABLE "audit_logs" ADD CONSTRAINT "audit_logs_actor_id_fkey" FOREIGN KEY ("actor_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "pick_lists" DROP CONSTRAINT IF EXISTS "pick_lists_sales_order_id_fkey";
ALTER TABLE "pick_lists" ADD CONSTRAINT "pick_lists_sales_order_id_fkey" FOREIGN KEY ("sales_order_id") REFERENCES "sales_orders"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "pick_list_lines" DROP CONSTRAINT IF EXISTS "pick_list_lines_pick_list_id_fkey";
ALTER TABLE "pick_list_lines" ADD CONSTRAINT "pick_list_lines_pick_list_id_fkey" FOREIGN KEY ("pick_list_id") REFERENCES "pick_lists"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "pick_list_lines" DROP CONSTRAINT IF EXISTS "pick_list_lines_item_id_fkey";
ALTER TABLE "pick_list_lines" ADD CONSTRAINT "pick_list_lines_item_id_fkey" FOREIGN KEY ("item_id") REFERENCES "items"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "pick_list_lines" DROP CONSTRAINT IF EXISTS "pick_list_lines_location_id_fkey";
ALTER TABLE "pick_list_lines" ADD CONSTRAINT "pick_list_lines_location_id_fkey" FOREIGN KEY ("location_id") REFERENCES "warehouse_locations"("id") ON DELETE CASCADE ON UPDATE CASCADE;
