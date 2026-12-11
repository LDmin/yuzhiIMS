---
name: export-download
description: >
  导出报告、表格、PPT 或图片。用户说「导出 / 下载 / 生成 csv / PPT / PNG」时使用。
  先取数再 `create_download`，不要把整份文件贴进回复。
metadata:
  triggers: 导出,下载,csv,xlsx,ppt,pptx,png,报告,表格
allowed-tools: get_reorder_suggestions suggest_replenishment list_exceptions audit_master_data list_purchase_orders list_sales_orders list_customer_aging list_supplier_aging create_download
---

# 导出下载

## 步骤

1. 先调用只读工具拿到数据（例如再订货建议先 `get_reorder_suggestions`），**不要**一上来就 `create_download`。
2. 再调用 `create_download`：指定 `filename`、`format`（csv / md / html / txt / xlsx / pptx / png）。
3. 表格用 `rows`；PPT 用 `slides`；PNG 时 `content` 必须是完整 HTML（内联样式，宽约 960px，系统字体，无外链、脚本、100vh）。
4. 回复里说明可下载，不要把整份文件内容贴进聊天。

## 示例

用户：把再订货建议导出成 csv 文件  
→ 先 `get_reorder_suggestions`，再 `create_download({ filename: "reorder.csv", format: "csv", rows: ... })`
