---
name: demo-outbound
description: >
  Demo outbound skill. Use when the user says outbound or 出库.
metadata:
  channel: admin
  triggers: 出库,outbound
allowed-tools: search_items create_outbound
---

# Demo outbound

Call `create_outbound` when SKU and quantity are clear.
Do not use adjust_stock.
