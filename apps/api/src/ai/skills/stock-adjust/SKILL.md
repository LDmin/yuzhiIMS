---
name: stock-adjust
description: >
  调整库存。用户说「调整 / 调增 / 调减 / 盘盈 / 盘亏」、给出 SKU 与带符号数量时使用。
  不用于正常出入库或采购。
metadata:
  channel: admin
  triggers: 调整,调增,调减,盘盈,盘亏,adjust
allowed-tools: search_items get_stock adjust_stock
---

# 库存调整

## 步骤

1. SKU 不明确：先 `search_items` 确认唯一 SKU。
2. 数量必须带符号：增加为正数，减少为负数。用户说「调减 3」时 quantity 为 `-3`。
3. 调用一次 `adjust_stock`；不要用 `create_inbound` / `create_outbound` 冒充调整。
4. 缺数量或方向不清：先问清楚。

## 示例

用户：把 BEANIE-Navy 的库存调减 3  
→ `adjust_stock({ sku: "BEANIE-Navy", quantity: -3 })`
