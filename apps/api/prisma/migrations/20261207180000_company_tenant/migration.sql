-- CreateEnum
CREATE TYPE "CompanyMemberKind" AS ENUM ('owner', 'admin', 'member');

-- CreateTable
CREATE TABLE "companies" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "expires_at" TIMESTAMP(3) NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "companies_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "departments" (
    "id" TEXT NOT NULL,
    "company_id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    CONSTRAINT "departments_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "company_members" (
    "id" TEXT NOT NULL,
    "company_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "department_id" TEXT,
    "kind" "CompanyMemberKind" NOT NULL DEFAULT 'member',
    "can_query" BOOLEAN NOT NULL DEFAULT true,
    "can_inbound" BOOLEAN NOT NULL DEFAULT false,
    "can_outbound" BOOLEAN NOT NULL DEFAULT false,
    "can_adjust" BOOLEAN NOT NULL DEFAULT false,
    "can_purchase" BOOLEAN NOT NULL DEFAULT false,
    "can_sales" BOOLEAN NOT NULL DEFAULT false,
    "can_approve_purchase" BOOLEAN NOT NULL DEFAULT false,
    "can_approve_sales" BOOLEAN NOT NULL DEFAULT false,
    "can_finance" BOOLEAN NOT NULL DEFAULT false,
    "can_stocktake" BOOLEAN NOT NULL DEFAULT false,
    "can_transfer" BOOLEAN NOT NULL DEFAULT false,
    "can_manage_org" BOOLEAN NOT NULL DEFAULT false,
    CONSTRAINT "company_members_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "member_warehouses" (
    "member_id" TEXT NOT NULL,
    "warehouse_id" TEXT NOT NULL,
    CONSTRAINT "member_warehouses_pkey" PRIMARY KEY ("member_id","warehouse_id")
);

CREATE UNIQUE INDEX "companies_code_key" ON "companies"("code");
CREATE UNIQUE INDEX "departments_company_id_code_key" ON "departments"("company_id", "code");
CREATE UNIQUE INDEX "company_members_user_id_key" ON "company_members"("user_id");
CREATE INDEX "company_members_company_id_idx" ON "company_members"("company_id");

ALTER TABLE "departments" ADD CONSTRAINT "departments_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "company_members" ADD CONSTRAINT "company_members_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "company_members" ADD CONSTRAINT "company_members_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "company_members" ADD CONSTRAINT "company_members_department_id_fkey" FOREIGN KEY ("department_id") REFERENCES "departments"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "member_warehouses" ADD CONSTRAINT "member_warehouses_member_id_fkey" FOREIGN KEY ("member_id") REFERENCES "company_members"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "warehouses" ADD COLUMN "company_id" TEXT;
ALTER TABLE "warehouses" ADD CONSTRAINT "warehouses_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "member_warehouses" ADD CONSTRAINT "member_warehouses_warehouse_id_fkey" FOREIGN KEY ("warehouse_id") REFERENCES "warehouses"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- 已有业务数据归到演示公司，查询员按原开关成为公司成员。试用到期设为一年后，避免上线即停用。
INSERT INTO "companies" ("id", "code", "name", "enabled", "expires_at", "created_at")
SELECT 'cmp_yuzhi_default', 'YUZHI', '羽织演示', true, NOW() + INTERVAL '365 days', NOW()
WHERE NOT EXISTS (SELECT 1 FROM "companies" WHERE "code" = 'YUZHI');

UPDATE "warehouses" SET "company_id" = 'cmp_yuzhi_default' WHERE "company_id" IS NULL;

INSERT INTO "company_members" (
    "id", "company_id", "user_id", "kind",
    "can_query", "can_inbound", "can_outbound", "can_adjust",
    "can_purchase", "can_sales", "can_approve_purchase", "can_approve_sales",
    "can_finance", "can_stocktake", "can_transfer", "can_manage_org"
)
SELECT
    'mem_' || "id",
    'cmp_yuzhi_default',
    "id",
    'member',
    "can_query", "can_inbound", "can_outbound", false,
    "can_purchase", "can_sales", "can_approve", "can_approve",
    "can_finance", ("can_inbound" OR "can_outbound"), ("can_inbound" OR "can_outbound"), false
FROM "users"
WHERE "role" = 'viewer'
  AND NOT EXISTS (SELECT 1 FROM "company_members" m WHERE m."user_id" = "users"."id");
