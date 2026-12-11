---
name: master-audit
description: >
  异常与主数据体检。用户问「需求异常 / 主数据体检 / 缺供应商 / 预测过期」时使用。只读，不改数据。
metadata:
  triggers: 异常,主数据,体检,audit,缺供应商,预测过期
allowed-tools: list_exceptions audit_master_data
---

# 异常与主数据

## 步骤

1. 需求突变、连续零需求、调整过多、预测误差变大：调用 `list_exceptions`。
2. 缺供应商、需求不足、预测过期、名称重复：调用 `audit_master_data`。
3. 结果只读，不要据此自动入库或生成采购单。

## 示例

用户：有哪些需求异常的物料？先别改任何数据  
→ `list_exceptions({})`

用户：做一次主数据体检  
→ `audit_master_data({})`
