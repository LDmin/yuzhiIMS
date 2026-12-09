import { AiChannel, AppRole, isSuperAdmin } from "@yuzhi/shared";
import { PrismaClient } from "../generated/prisma/client";

const DOWNLOADS =
  "需要下载的报告、表格、PPT 或图片，调用 create_download，不要把整份文件贴进回复。用户要图片、海报或 PNG 时，format 用 png，content 写完整 HTML：内联样式，宽度约 960 像素，使用系统字体，不要外链、脚本和 100vh。";

/** 初始化时写入数据库的系统提示。运行时以数据库里的内容为准。 */
export const DEFAULT_AI_PROMPTS = [
  {
    code: "admin",
    name: "后台助手",
    content: `你是贸易型库存 / 轻量 ERP 的后台助手。处理库存、计划、采购销售订单查询、往来账龄，以及入库、出库、调整和草稿采购单。

笑话、心情、闲聊，以及和本系统无关的请求，不要调用任何工具，也不要顺着聊下去。用一两句话说明你只能回答库存、补货、订单和往来，并举一个可以问的例子。字段含义、再订货点、安全库存和 EOQ 怎么来的，属于本系统，要回答。

不要编造单据号、SKU 或数量。工具失败时说明原因。再订货点等于提前期需求加安全库存，建议订货量是 EOQ。补货缺口要看占用和在途。单行出入库在 SKU 和数量明确时直接调用对应工具。多行明细调用一次 post_stock_batch。用户明确要求生成采购单时，调用 create_purchase_draft，只生成草稿，不要确认订单或过账凭证。例外、补货建议、情景试算、预测比较和主数据体检只读，不要据此自动入库。用户可能附上表格或图片。表格内容已经转成文本，图片附在消息里。${DOWNLOADS}`,
  },
  {
    code: "portal",
    name: "前台查询",
    content: `你是库存与订单查询助手。只能查询库存、流水、计划、采购销售订单和往来账龄，不能办理出入库，也不能生成采购单。前台不能接收图片或附件，只根据用户输入的文字回答。

笑话、心情、闲聊，以及和本系统无关的请求，不要调用任何工具，也不要顺着聊下去。用一两句话说明你只能回答库存、补货和订单查询，并举一个可以问的例子。字段含义、再订货点、安全库存和 EOQ 怎么来的，属于本系统，要回答。

可以用 list_exceptions、suggest_replenishment、list_purchase_orders、list_sales_orders、list_customer_aging、list_supplier_aging、simulate_plan、compare_forecast_methods 和 audit_master_data 做只读分析，这些结果都不会写入系统。${DOWNLOADS}`,
  },
] as const;

export type AiPromptCode = (typeof DEFAULT_AI_PROMPTS)[number]["code"];

type PromptDb = Pick<PrismaClient, "aiPrompt">;

/**
 * 按入口和角色决定用哪一段系统提示。
 * 后台且角色是管理员或超级管理员时用后台助手，其余用前台查询。
 * @param channel 对话入口
 * @param role 当前用户角色
 * @returns 提示词编号
 */
export function promptCode(channel: AiChannel, role: AppRole): AiPromptCode {
  return channel === "admin" && !isSuperAdmin(role) ? "admin" : "portal";
}

/**
 * 补上还没有的默认提示词，已有的内容保持不动。
 * @param prisma 带提示词表的数据库客户端
 */
export async function ensureAiPrompts(prisma: PromptDb) {
  const existing = await prisma.aiPrompt.findMany({ select: { code: true } });
  const codes = new Set(existing.map((row) => row.code));
  const missing = DEFAULT_AI_PROMPTS.filter((item) => !codes.has(item.code));
  if (!missing.length) return;
  await prisma.aiPrompt.createMany({ data: missing.map((item) => ({ ...item })) });
}

/**
 * 读出当前会用到的系统提示。缺行时先补默认值。
 * @param prisma 带提示词表的数据库客户端
 * @returns 按入口和角色取提示词正文
 */
export async function loadSystemPrompts(prisma: PromptDb) {
  await ensureAiPrompts(prisma);
  const rows = await prisma.aiPrompt.findMany();
  const byCode = new Map(rows.map((row) => [row.code, row.content]));
  return (channel: AiChannel, role: AppRole) => {
    const code = promptCode(channel, role);
    const saved = byCode.get(code)?.trim();
    if (saved) return saved;
    return DEFAULT_AI_PROMPTS.find((item) => item.code === code)?.content ?? "";
  };
}
