import OpenAI from "openai";
import { PrismaClient } from "../../generated/prisma/client";
import { EvalCase } from "./cases";
import { ObservedCall, scoreCase } from "./score";
import { suggest, Suggestion } from "./advice";
import { loadSystemPrompts } from "../prompts";
import { skillFilterFor, skills } from "../skills.service";
import { WRITE_TOOLS, buildToolSchemas } from "../tools";

export interface EvalCaseResult {
  id: string;
  pass: boolean;
  message: string;
  channel: EvalCase["channel"];
  role: EvalCase["role"];
  reasons: string[];
  calls: ObservedCall[];
  reply: string;
}

export interface EvalReport {
  model: string;
  passed: number;
  total: number;
  results: EvalCaseResult[];
  suggestions: Suggestion[];
}

/**
 * 按用例跑工具循环并打分。写库存只记轨迹，不落库。
 * @param input 模型、数据库和用例
 * @returns 每条结果和优化建议
 */
export async function runEval(input: {
  prisma: PrismaClient;
  apiKey: string;
  baseURL: string;
  model: string;
  cases: EvalCase[];
  signal?: AbortSignal;
}): Promise<EvalReport> {
  const items = await input.prisma.item.findMany({ select: { sku: true } });
  if (!items.length) throw new Error("物料主数据是空的，先完成数据库初始化");
  const knownSkus = new Set(items.map((item) => item.sku));
  const systemPrompt = await loadSystemPrompts(input.prisma);
  const client = new OpenAI({ apiKey: input.apiKey, baseURL: input.baseURL });
  const results: EvalCaseResult[] = [];
  for (const testCase of input.cases) {
    if (input.signal?.aborted) throw new Error("评测已中断");
    const traced = await collectCalls(client, input.model, input.prisma, testCase, systemPrompt, input.signal);
    const scored = scoreCase(testCase, traced.calls, knownSkus, traced.reply);
    results.push({
      id: testCase.id,
      pass: scored.pass,
      message: testCase.message,
      channel: testCase.channel,
      role: testCase.role,
      reasons: scored.reasons,
      calls: traced.calls,
      reply: traced.reply,
    });
  }
  const passed = results.filter((item) => item.pass).length;
  return {
    model: input.model,
    passed,
    total: results.length,
    results,
    suggestions: suggest(results.map((item, index) => ({ ...item, acceptTools: input.cases[index].acceptTools }))),
  };
}

/**
 * 跟完一段工具循环。读工具返回主数据里的简表，写工具只回“未落库”。
 * @param client OpenAI 兼容客户端
 * @param model 模型名
 * @param prisma 只读查询用的数据库客户端
 * @param testCase 用例
 * @param systemPrompt 按入口和角色取出的系统提示
 * @param signal 客户端断开时中止
 * @returns 轨迹里的全部调用，以及不再调工具时的文字回复
 */
async function collectCalls(
  client: OpenAI,
  model: string,
  prisma: PrismaClient,
  testCase: EvalCase,
  systemPrompt: (channel: EvalCase["channel"], role: EvalCase["role"]) => string,
  signal?: AbortSignal,
): Promise<{ calls: ObservedCall[]; reply: string }> {
  const tools = buildToolSchemas(testCase.channel, testCase.role);
  const systemContent = skills.compose(
    systemPrompt(testCase.channel, testCase.role),
    testCase.message,
    skillFilterFor(testCase.channel),
  );
  const messages: OpenAI.Chat.Completions.ChatCompletionMessageParam[] = [
    { role: "system", content: systemContent },
    { role: "user", content: testCase.message },
  ];
  const observed: ObservedCall[] = [];
  let reply = "";
  for (let round = 0; round < 4; round += 1) {
    if (signal?.aborted) throw new Error("评测已中断");
    const completion = await client.chat.completions.create(
      { model, temperature: 0, messages, tools },
      { signal },
    );
    const message = completion.choices[0]?.message;
    const toolCalls = message?.tool_calls ?? [];
    if (!message || !toolCalls.length) {
      reply = messageText(message?.content);
      break;
    }
    messages.push(message);
    for (const call of toolCalls) {
      if (call.type !== "function") continue;
      const args = parseArgs(call.function.arguments);
      observed.push({ name: call.function.name, arguments: args });
      messages.push({
        role: "tool",
        tool_call_id: call.id,
        content: JSON.stringify(await previewTool(call.function.name, args, prisma)),
      });
    }
  }
  return { calls: observed, reply };
}

/**
 * 取出助手消息里的文字。多段内容拼成一段。
 * @param content 模型返回的内容
 * @returns 去掉首尾空白的回复
 */
function messageText(content: unknown): string {
  if (typeof content === "string") return content.trim();
  if (!Array.isArray(content)) return "";
  return content
    .map((part) => {
      if (typeof part === "string") return part;
      if (part && typeof part === "object" && "text" in part && typeof part.text === "string") return part.text;
      return "";
    })
    .join("")
    .trim();
}

/**
 * 为评测准备工具结果。写操作不落库。
 * @param name 工具名
 * @param args 模型给出的参数
 * @param prisma 数据库客户端
 * @returns 回给模型的 JSON
 */
async function previewTool(name: string, args: Record<string, unknown>, prisma: PrismaClient) {
  if ((WRITE_TOOLS as readonly string[]).includes(name)) return { ok: false, skipped: true, error: "评测未落库" };
  if (name === "search_items") {
    const query = String(args.query ?? "").trim();
    return prisma.item.findMany({
      where: query ? { OR: [{ sku: { contains: query } }, { name: { contains: query } }] } : undefined,
      select: { sku: true, name: true },
      take: 8,
    });
  }
  if (name === "get_reorder_suggestions" || name === "list_exceptions" || name === "audit_master_data") return [];
  if (name === "suggest_replenishment") return { saved: false, groups: [] };
  if (name === "list_purchase_orders" || name === "list_sales_orders") return [];
  if (name === "list_customer_aging" || name === "list_supplier_aging") return [];
  if (name === "create_download") return { fileId: "eval", filename: "eval.csv" };
  const sku = String(args.sku ?? "");
  const item = sku ? await prisma.item.findFirst({ where: { sku }, select: { sku: true, name: true } }) : null;
  if (!item) return { ok: false, error: `物料不存在：${sku}` };
  if (name === "list_transactions") return [];
  if (name === "simulate_plan") return { sku: item.sku, name: item.name, saved: false, safetyStock: 12, reorderPoint: 40, eoq: 80 };
  if (name === "compare_forecast_methods") return { sku: item.sku, saved: false, suggestion: "保持当前方法" };
  return { sku: item.sku, name: item.name, onHand: 10, available: 10, belowReorder: false };
}

/**
 * 解析模型给出的参数 JSON。
 * @param raw 参数字符串
 * @returns 对象；无法解析时为空对象
 */
function parseArgs(raw: string): Record<string, unknown> {
  try {
    const parsed = JSON.parse(raw || "{}") as unknown;
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}
