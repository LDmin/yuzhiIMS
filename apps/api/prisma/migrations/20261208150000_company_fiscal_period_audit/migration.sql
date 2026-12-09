-- 会计期间按公司隔离；审计日志带公司维度。

ALTER TABLE "fiscal_periods" ADD COLUMN IF NOT EXISTS "company_id" TEXT;

-- 先去掉全局 (year, month) 唯一，否则无法为多公司复制同年月。
DROP INDEX IF EXISTS "fiscal_periods_year_month_key";

-- 已有期间：挂到最早创建的公司。
UPDATE "fiscal_periods" fp
SET "company_id" = (SELECT c.id FROM "companies" c ORDER BY c."created_at" ASC LIMIT 1)
WHERE fp."company_id" IS NULL
  AND EXISTS (SELECT 1 FROM "companies");

-- 其余公司复制同年月状态。
INSERT INTO "fiscal_periods" ("id", "year", "month", "status", "company_id")
SELECT
  md5(random()::text || clock_timestamp()::text || c.id || fp.year::text || fp.month::text),
  fp."year",
  fp."month",
  fp."status",
  c.id
FROM "companies" c
CROSS JOIN (
  SELECT DISTINCT ON ("year", "month") "id", "year", "month", "status", "company_id"
  FROM "fiscal_periods"
  WHERE "company_id" IS NOT NULL
  ORDER BY "year", "month", "id"
) fp
WHERE c.id <> fp."company_id"
  AND NOT EXISTS (
    SELECT 1 FROM "fiscal_periods" x
    WHERE x."company_id" = c.id AND x."year" = fp."year" AND x."month" = fp."month"
  );

-- 无公司残留期间（空库迁移）直接删除，避免 NOT NULL 失败。
DELETE FROM "fiscal_periods" WHERE "company_id" IS NULL;

ALTER TABLE "fiscal_periods" ALTER COLUMN "company_id" SET NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS "fiscal_periods_company_id_year_month_key" ON "fiscal_periods"("company_id", "year", "month");
CREATE INDEX IF NOT EXISTS "fiscal_periods_company_id_idx" ON "fiscal_periods"("company_id");

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'fiscal_periods_company_id_fkey'
  ) THEN
    ALTER TABLE "fiscal_periods"
      ADD CONSTRAINT "fiscal_periods_company_id_fkey"
      FOREIGN KEY ("company_id") REFERENCES "companies"("id")
      ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;

ALTER TABLE "audit_logs" ADD COLUMN IF NOT EXISTS "company_id" TEXT;

UPDATE "audit_logs" al
SET "company_id" = m."company_id"
FROM "company_members" m
WHERE al."actor_id" = m."user_id" AND al."company_id" IS NULL;

CREATE INDEX IF NOT EXISTS "audit_logs_company_id_created_at_idx" ON "audit_logs"("company_id", "created_at");

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'audit_logs_company_id_fkey'
  ) THEN
    ALTER TABLE "audit_logs"
      ADD CONSTRAINT "audit_logs_company_id_fkey"
      FOREIGN KEY ("company_id") REFERENCES "companies"("id")
      ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $$;
