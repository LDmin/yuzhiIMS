import { AiChannel, AiToolCaps, AppRole, isToolAllowed } from "@yuzhi/shared";
import OpenAI from "openai";

/** 会改库存或生成草稿采购单的工具。评测里，只读问题碰到它们即判失败。 */
export const WRITE_TOOLS = [
  "create_inbound",
  "create_outbound",
  "post_stock_batch",
  "adjust_stock",
  "create_purchase_draft",
] as const;

/**
 * 按入口、平台角色和公司权限筛出模型可以调用的工具定义。
 * @param channel 对话入口
 * @param role 当前用户角色
 * @param caps 公司 can*；评测可不传
 */
export function buildToolSchemas(
  channel: AiChannel,
  role: AppRole,
  caps?: AiToolCaps | null,
): OpenAI.Chat.Completions.ChatCompletionTool[] {
  const all: OpenAI.Chat.Completions.ChatCompletionTool[] = [
    tool("search_items", "按 SKU 或名称搜索物料和库存", { query: { type: "string" } }, ["query"]),
    tool("get_stock", "查看一个 SKU 的库存、再订货点和 EOQ", { sku: { type: "string" } }, ["sku"]),
    tool("list_transactions", "查看某个 SKU 的近期出入库流水", { sku: { type: "string" } }, ["sku"]),
    tool("get_reorder_suggestions", "列出现存量加在途量已经降到再订货点及以下的物料", {}, []),
    tool("list_exceptions", "列出需求突变、连续零需求、调整过多或预测误差变大的物料。只读，不改数据。", {}, []),
    tool(
      "suggest_replenishment",
      "把跌破再订货点的物料按供应商归成补货建议。只返回建议，不生成采购单或入库单。",
      {},
      [],
    ),
    tool(
      "create_purchase_draft",
      "按供应商和明细生成草稿采购订单。不确认、不过账。需要 supplierCode 和 lines。",
      {
        supplierCode: { type: "string" },
        lines: {
          type: "array",
          items: {
            type: "object",
            properties: { sku: { type: "string" }, quantity: { type: "number" }, price: { type: "number" } },
            required: ["sku", "quantity"],
          },
        },
        note: { type: "string" },
      },
      ["supplierCode", "lines"],
    ),
    tool("list_purchase_orders", "列出采购订单及状态", {}, []),
    tool("list_sales_orders", "列出销售订单及状态", {}, []),
    tool("list_customer_aging", "列出客户未核销应收和账龄", {}, []),
    tool("list_supplier_aging", "列出供应商未核销应付和账龄", {}, []),
    tool(
      "simulate_plan",
      "按新的提前期或需求倍数试算安全库存、再订货点和订货量。不写入计划。leadTimeDays 与 demandFactor 至少给一个。",
      {
        sku: { type: "string" },
        leadTimeDays: { type: "number" },
        demandFactor: { type: "number" },
      },
      ["sku"],
    ),
    tool(
      "compare_forecast_methods",
      "比较六种预测方法的历史误差，并建议是否更换。不修改物料上的方法。",
      { sku: { type: "string" } },
      ["sku"],
    ),
    tool("audit_master_data", "检查缺少供应商、需求不足、预测过期或名称重复的物料。只读。", {}, []),
    tool("explain_planning", "解释某个 SKU 的预测、安全库存、再订货点和 EOQ", { sku: { type: "string" } }, ["sku"]),
    tool("create_inbound", "办理一行入库", { sku: { type: "string" }, quantity: { type: "number" }, note: { type: "string" } }, ["sku", "quantity"]),
    tool("create_outbound", "办理一行出库", { sku: { type: "string" }, quantity: { type: "number" }, note: { type: "string" } }, ["sku", "quantity"]),
    tool(
      "post_stock_batch",
      "按表格或图片中的多行明细，一次办理入库或出库。不要逐行调用。",
      {
        type: { type: "string", enum: ["inbound", "outbound"] },
        note: { type: "string" },
        lines: {
          type: "array",
          items: {
            type: "object",
            properties: { sku: { type: "string" }, quantity: { type: "number" } },
            required: ["sku", "quantity"],
          },
        },
      },
      ["type", "lines"],
    ),
    tool("adjust_stock", "按带符号的数量调整库存，正数增加，负数减少", { sku: { type: "string" }, quantity: { type: "number" }, note: { type: "string" } }, ["sku", "quantity"]),
    tool(
      "create_download",
      "生成可下载的报告、表格、演示文稿或图片。格式用 csv、md、html、txt、xlsx、pptx 或 png。png 的 content 必须是完整 HTML，服务端会把它渲染成图片。",
      {
        filename: { type: "string" },
        format: { type: "string", enum: ["csv", "md", "html", "txt", "xlsx", "pptx", "png"] },
        title: { type: "string" },
        content: { type: "string" },
        rows: { type: "array", items: { type: "array", items: { type: "string" } } },
        slides: {
          type: "array",
          items: {
            type: "object",
            properties: { title: { type: "string" }, bullets: { type: "array", items: { type: "string" } } },
          },
        },
      },
      ["filename", "format"],
    ),
  ];
  return all.filter(
    (item) => item.type === "function" && isToolAllowed(channel, role, item.function.name, caps),
  );
}

/**
 * 组装一个 OpenAI function 工具定义。
 * @param name 工具名
 * @param description 给模型看的用途说明
 * @param properties 参数字段
 * @param required 必填字段
 * @returns 函数工具定义
 */
function tool(
  name: string,
  description: string,
  properties: Record<string, unknown>,
  required: string[],
): OpenAI.Chat.Completions.ChatCompletionTool {
  return {
    type: "function",
    function: {
      name,
      description,
      parameters: { type: "object", properties, required, additionalProperties: false },
    },
  };
}
