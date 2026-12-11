---
name: stock-query
description: >
  查询库存与流水。用户问「还有多少 / 库存 / 现存量 / 出入库流水」时使用。只读，不改库存。
metadata:
  triggers: 库存,还有多少,还有货,现存量,流水,出入库
allowed-tools: search_items get_stock explain_planning list_transactions
---

# 库存查询

## 步骤

1. 只有名称没有 SKU：先 `search_items`，再查库存。
2. 已知 SKU：用 `get_stock` 或 `explain_planning` 看现存量、再订货点、EOQ。
3. 问近期流水：用 `list_transactions`。
4. 只读。不要入库、出库、调整或生成采购单。模糊「库存太低帮我处理」时先查清现状并给建议，不要直接写库存。

## 示例

用户：TEE-Black 现在还有多少库存？  
→ `get_stock({ sku: "TEE-Black" })`

用户：看一下 JEAN-Blue 最近的出入库流水  
→ `list_transactions({ sku: "JEAN-Blue" })`
