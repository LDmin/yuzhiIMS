-- 原先没有仓库关联表示可操作本公司全部仓库。改成必须显式勾选后，把现有人员补上当前全部仓库，避免已在用的账号失去权限。
INSERT INTO "member_warehouses" ("member_id", "warehouse_id")
SELECT m."id", w."id"
FROM "company_members" m
JOIN "warehouses" w ON w."company_id" = m."company_id"
WHERE NOT EXISTS (
  SELECT 1 FROM "member_warehouses" mw WHERE mw."member_id" = m."id"
);
