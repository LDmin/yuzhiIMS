---
name: purchase-draft
description: >
  生成草稿采购订单。用户明确要求「生成采购单 / 下采购草稿」、并给出供应商与明细时使用。
  只建草稿，不确认、不过账。
metadata:
  channel: admin
  triggers: 采购单,采购草稿,生成采购,create_purchase,下单采购
allowed-tools: search_items suggest_replenishment create_purchase_draft list_purchase_orders
---

# 草稿采购单

## 步骤

1. 仅当用户**明确**要求生成采购单时才调用 `create_purchase_draft`。只说「补货建议」时用补货技能，不要自动建单。
2. 需要 `supplierCode` 和至少一行 `lines`（sku、quantity；price 可选）。
3. 明细或供应商不清：先问，或先 `suggest_replenishment` / `search_items` 再确认。
4. 只生成草稿，不要声称已确认订单或已过账。

## 示例

用户：按供应商 SUP-01 给 TEE-Black 生成 50 件采购草稿  
→ `create_purchase_draft({ supplierCode: "SUP-01", lines: [{ sku: "TEE-Black", quantity: 50 }] })`
