-- 部门支持树形父子结构。

ALTER TABLE "departments" ADD COLUMN IF NOT EXISTS "parent_id" TEXT;
CREATE INDEX IF NOT EXISTS "departments_company_id_idx" ON "departments"("company_id");
CREATE INDEX IF NOT EXISTS "departments_parent_id_idx" ON "departments"("parent_id");
ALTER TABLE "departments" DROP CONSTRAINT IF EXISTS "departments_parent_id_fkey";
ALTER TABLE "departments" ADD CONSTRAINT "departments_parent_id_fkey"
  FOREIGN KEY ("parent_id") REFERENCES "departments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
