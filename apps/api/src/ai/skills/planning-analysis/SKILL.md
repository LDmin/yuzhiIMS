---
name: planning-analysis
description: >
  计划试算与预测分析。用户问「再订货点怎么来的 / 提前期变化 / 比较预测方法 /
  安全库存 / EOQ」时使用。只读，不写入计划。
metadata:
  triggers: 再订货点,安全库存,EOQ,提前期,预测方法,试算,simulate,比较预测
allowed-tools: explain_planning get_stock simulate_plan compare_forecast_methods
---

# 计划与预测

## 步骤

1. 解释某 SKU 的再订货点 / 安全库存 / EOQ：用 `explain_planning`（或 `get_stock`）。
2. 「如果提前期改成 N 天 / 需求变为若干倍」：用 `simulate_plan`，`leadTimeDays` 与 `demandFactor` 至少给一个；**不写入**计划。
3. 比较预测方法：用 `compare_forecast_methods`；**不修改**物料上的方法。
4. 公式说明：再订货点 = 提前期需求 + 安全库存；建议订货量是 EOQ。

## 示例

用户：如果 TEE-Black 的提前期改成 21 天，安全库存和再订货点会怎样？不要写入计划  
→ `simulate_plan({ sku: "TEE-Black", leadTimeDays: 21 })`

用户：比较一下 CAP-Black 的预测方法，不要修改物料上的方法  
→ `compare_forecast_methods({ sku: "CAP-Black" })`
