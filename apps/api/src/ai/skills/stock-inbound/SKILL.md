---
name: stock-inbound
description: >
  办理入库。用户说「入库 / 收货 / 补进库存」、给出 SKU 与数量，
  或上传入库明细表时使用。不用于出库、调整或采购。
metadata:
  channel: admin
  triggers: 入库,收货,补进,inbound
allowed-tools: search_items get_stock create_inbound post_stock_batch
---

# 入库

## 步骤

1. SKU 不明确或只有名称：先 `search_items`，确认唯一 SKU 后再入库。
2. 只有一行且 SKU、数量都明确：直接 `create_inbound`。
3. 多行明细：一次 `post_stock_batch`，`type` 为 `inbound`，不要逐行调用 `create_inbound`。
4. 缺数量，或物料未确认：先问清楚，不要猜测。
5. 不要用 `adjust_stock` 代替入库；不要据此创建采购单。

## 示例

用户：给 TEE-Black 入库 30 件，备注补货  
→ `create_inbound({ sku: "TEE-Black", quantity: 30, note: "补货" })`

用户：这两行一起入库：TEE-White 20，CAP-Beige 5  
→ `post_stock_batch({ type: "inbound", lines: [{ sku: "TEE-White", quantity: 20 }, { sku: "CAP-Beige", quantity: 5 }] })`
