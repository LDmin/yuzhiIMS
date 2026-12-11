---
name: orders-aging
description: >
  查询采购/销售订单与往来账龄。用户问「采购订单 / 销售订单 / 应收 / 应付 / 账龄」时使用。只读。
metadata:
  triggers: 采购订单,销售订单,应收,应付,账龄,aging,未核销
allowed-tools: list_purchase_orders list_sales_orders list_customer_aging list_supplier_aging
---

# 订单与账龄

## 步骤

1. 采购订单及状态：`list_purchase_orders`。
2. 销售订单及状态：`list_sales_orders`。
3. 客户未核销应收与账龄：`list_customer_aging`。
4. 供应商未核销应付与账龄：`list_supplier_aging`。
5. 只读，不办出入库、不生成采购草稿。

## 示例

用户：列出当前采购订单  
→ `list_purchase_orders({})`
