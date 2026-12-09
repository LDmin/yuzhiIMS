-- 历史全局唯一索引是 UNIQUE INDEX，不是 CONSTRAINT；此前 DROP CONSTRAINT 未删掉。

DROP INDEX IF EXISTS "warehouses_code_key";
DROP INDEX IF EXISTS "items_sku_key";
DROP INDEX IF EXISTS "suppliers_code_key";
DROP INDEX IF EXISTS "customers_code_key";
DROP INDEX IF EXISTS "item_groups_code_key";
