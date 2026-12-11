---
name: stock-outbound
description: >
  办理出库。用户说「出库 / 发货 / 扣库存」、给出 SKU 与数量，
  或上传出库明细表时使用。不用于入库、调整或采购。
metadata:
  channel: admin
  triggers: 出库,发货,扣库存,outbound
allowed-tools: search_items get_stock create_outbound post_stock_batch
---

# 出库

## 步骤

1. SKU 不明确或只有名称：先 `search_items`，确认唯一 SKU 后再出库。
2. 只有一行且 SKU、数量都明确：直接 `create_outbound`。
3. 多行明细：一次 `post_stock_batch`，`type` 为 `outbound`，不要逐行调用 `create_outbound`。
4. 缺数量，或物料未确认：先问清楚，不要猜测。
5. 不要用 `adjust_stock` 代替出库；不要据此创建采购单。

## 示例

用户：JEAN-Blue 出库 10  
→ `create_outbound({ sku: "JEAN-Blue", quantity: 10 })`

用户：这两行一起出库：TEE-White 20，CAP-Beige 5  
→ `post_stock_batch({ type: "outbound", lines: [{ sku: "TEE-White", quantity: 20 }, { sku: "CAP-Beige", quantity: 5 }] })`
