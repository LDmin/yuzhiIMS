-- 商品管理从组织管理中拆出。所有者和公司管理员，以及原先能管组织的成员，默认拥有。

ALTER TABLE "company_members" ADD COLUMN IF NOT EXISTS "can_manage_items" BOOLEAN NOT NULL DEFAULT false;

UPDATE "company_members"
SET "can_manage_items" = true
WHERE kind IN ('owner', 'admin') OR can_manage_org = true;
