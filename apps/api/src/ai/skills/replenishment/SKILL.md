---
name: replenishment
description: >
  补货与再订货建议。用户问「该补货 / 再订货点 / 按供应商补货」时使用。
  只返回建议，默认不生成采购单、不入库。
metadata:
  triggers: 补货,再订货,到了再订货,按供应商
allowed-tools: get_reorder_suggestions suggest_replenishment search_items get_stock
---

# 补货建议

## 步骤

1. 「哪些到了再订货点」：调用 `get_reorder_suggestions`。
2. 「按供应商列补货建议」：调用 `suggest_replenishment`。
3. 补货缺口要结合占用和在途理解工具结果；再订货点 = 提前期需求 + 安全库存，建议订货量参考 EOQ。
4. **只读**：不要自动 `create_inbound` / `create_purchase_draft`。用户明确要求生成采购单时，再走采购草稿技能。

## 示例

用户：按供应商给我补货建议，不要生成入库单  
→ `suggest_replenishment({})`
