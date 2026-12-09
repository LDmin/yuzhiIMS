-- 物料、仓库、供应商、客户、分类强制归属公司，编码在公司内唯一。

-- 1) 确保有默认公司承接历史数据
INSERT INTO "companies" ("id", "code", "name", "enabled", "plan", "expires_at", "created_at")
SELECT 'cmp_yuzhi_default', 'YUZHI', '羽织演示', true, 'standard', NOW() + INTERVAL '365 days', NOW()
WHERE NOT EXISTS (SELECT 1 FROM "companies" WHERE "id" = 'cmp_yuzhi_default');

-- 2) 仓库：补齐空公司，改唯一约束
UPDATE "warehouses" SET "company_id" = 'cmp_yuzhi_default' WHERE "company_id" IS NULL;
ALTER TABLE "warehouses" DROP CONSTRAINT IF EXISTS "warehouses_code_key";
DROP INDEX IF EXISTS "warehouses_code_key";
ALTER TABLE "warehouses" ALTER COLUMN "company_id" SET NOT NULL;
ALTER TABLE "warehouses" DROP CONSTRAINT IF EXISTS "warehouses_company_id_fkey";
ALTER TABLE "warehouses" ADD CONSTRAINT "warehouses_company_id_fkey"
  FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE CASCADE ON UPDATE CASCADE;
CREATE UNIQUE INDEX IF NOT EXISTS "warehouses_company_id_code_key" ON "warehouses"("company_id", "code");
CREATE INDEX IF NOT EXISTS "warehouses_company_id_idx" ON "warehouses"("company_id");

-- 3) 供应商
ALTER TABLE "suppliers" ADD COLUMN IF NOT EXISTS "company_id" TEXT;
UPDATE "suppliers" SET "company_id" = 'cmp_yuzhi_default' WHERE "company_id" IS NULL;
ALTER TABLE "suppliers" ALTER COLUMN "company_id" SET NOT NULL;
ALTER TABLE "suppliers" DROP CONSTRAINT IF EXISTS "suppliers_code_key";
DROP INDEX IF EXISTS "suppliers_code_key";
ALTER TABLE "suppliers" ADD CONSTRAINT "suppliers_company_id_fkey"
  FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE CASCADE ON UPDATE CASCADE;
CREATE UNIQUE INDEX IF NOT EXISTS "suppliers_company_id_code_key" ON "suppliers"("company_id", "code");
CREATE INDEX IF NOT EXISTS "suppliers_company_id_idx" ON "suppliers"("company_id");

-- 4) 客户
ALTER TABLE "customers" ADD COLUMN IF NOT EXISTS "company_id" TEXT;
UPDATE "customers" SET "company_id" = 'cmp_yuzhi_default' WHERE "company_id" IS NULL;
ALTER TABLE "customers" ALTER COLUMN "company_id" SET NOT NULL;
ALTER TABLE "customers" DROP CONSTRAINT IF EXISTS "customers_code_key";
DROP INDEX IF EXISTS "customers_code_key";
ALTER TABLE "customers" ADD CONSTRAINT "customers_company_id_fkey"
  FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE CASCADE ON UPDATE CASCADE;
CREATE UNIQUE INDEX IF NOT EXISTS "customers_company_id_code_key" ON "customers"("company_id", "code");
CREATE INDEX IF NOT EXISTS "customers_company_id_idx" ON "customers"("company_id");

-- 5) 物料分类
ALTER TABLE "item_groups" ADD COLUMN IF NOT EXISTS "company_id" TEXT;
UPDATE "item_groups" SET "company_id" = 'cmp_yuzhi_default' WHERE "company_id" IS NULL;
ALTER TABLE "item_groups" ALTER COLUMN "company_id" SET NOT NULL;
ALTER TABLE "item_groups" DROP CONSTRAINT IF EXISTS "item_groups_code_key";
DROP INDEX IF EXISTS "item_groups_code_key";
ALTER TABLE "item_groups" ADD CONSTRAINT "item_groups_company_id_fkey"
  FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE CASCADE ON UPDATE CASCADE;
CREATE UNIQUE INDEX IF NOT EXISTS "item_groups_company_id_code_key" ON "item_groups"("company_id", "code");
CREATE INDEX IF NOT EXISTS "item_groups_company_id_idx" ON "item_groups"("company_id");

-- 6) 物料
ALTER TABLE "items" ADD COLUMN IF NOT EXISTS "company_id" TEXT;
UPDATE "items" SET "company_id" = 'cmp_yuzhi_default' WHERE "company_id" IS NULL;
ALTER TABLE "items" ALTER COLUMN "company_id" SET NOT NULL;
ALTER TABLE "items" DROP CONSTRAINT IF EXISTS "items_sku_key";
DROP INDEX IF EXISTS "items_sku_key";
ALTER TABLE "items" ADD CONSTRAINT "items_company_id_fkey"
  FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE CASCADE ON UPDATE CASCADE;
CREATE UNIQUE INDEX IF NOT EXISTS "items_company_id_sku_key" ON "items"("company_id", "sku");
CREATE INDEX IF NOT EXISTS "items_company_id_idx" ON "items"("company_id");
