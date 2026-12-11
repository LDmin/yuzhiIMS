import { BadRequestException, Injectable, NotFoundException, OnModuleDestroy, OnModuleInit } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { AiChannel, AiToolCaps, AppRole, batchStockPermitted, isToolAllowed } from "@yuzhi/shared";
import OpenAI from "openai";
import { AuthUser } from "../auth/auth.decorators";
import { requireCompanyId, tenantScope } from "../company/tenant";
import { FinanceService } from "../erp/finance.service";
import { PurchasingService } from "../erp/purchasing.service";
import { SalesService } from "../erp/sales.service";
import { replenishmentGap } from "../erp/money";
import { InventoryService } from "../inventory/inventory.service";
import { ItemsService } from "../items/items.service";
import { PlanningService } from "../planning/planning.service";
import { PrismaService } from "../prisma/prisma.module";
import { IncomingAttachment, prepareAttachments } from "./attachments";
import { purgeExpiredDownloads, writeDownload } from "./downloads";
import { auditMasterData, listExceptions } from "./insights";
import { loadSystemPrompts } from "./prompts";
import { skillFilterFor, skills } from "./skills.service";
import { buildToolSchemas } from "./tools";

export type ChatEvent =
  | { type: "conversation"; conversationId: string }
  | { type: "delta"; text: string }
  | {
      type: "tool";
      id: string;
      name: string;
      status: "running" | "ok" | "error";
      result?: { docNo?: string; error?: string; sku?: string; fileId?: string; filename?: string; lineCount?: number };
    }
  | {
      type: "done";
      usage?: { promptTokens: number; completionTokens: number; costUsd: number | null };
    }
  | { type: "error"; message: string };

interface UsageBucket {
  promptTokens: number;
  completionTokens: number;
  cacheHitTokens: number;
  cacheMissTokens: number;
}

interface PendingToolCall {
  id: string;
  name: string;
  arguments: string;
}

const READ_TOOLS = new Set([
  "search_items",
  "get_stock",
  "explain_planning",
  "list_transactions",
  "get_reorder_suggestions",
  "list_exceptions",
  "suggest_replenishment",
  "list_purchase_orders",
  "list_sales_orders",
  "list_customer_aging",
  "list_supplier_aging",
  "simulate_plan",
  "compare_forecast_methods",
  "audit_master_data",
]);

@Injectable()
export class AiService implements OnModuleInit, OnModuleDestroy {
  private purgeTimer?: ReturnType<typeof setInterval>;

  /**
   * 注入配置、数据库、物料和库存服务。
   * @param config 环境配置
   * @param prisma 数据库客户端
   * @param items 物料服务
   * @param inventory 库存服务
   * @param planning 计划试算，不负责写入
   */
  constructor(
    private readonly config: ConfigService,
    private readonly prisma: PrismaService,
    private readonly items: ItemsService,
    private readonly inventory: InventoryService,
    private readonly planning: PlanningService,
    private readonly purchasing: PurchasingService,
    private readonly sales: SalesService,
    private readonly finance: FinanceService,
  ) {}

  /**
   * 启动时清一次过期文件，之后每小时再清。
   */
  onModuleInit() {
    void this.purgeGenerated();
    this.purgeTimer = setInterval(() => void this.purgeGenerated(), 60 * 60 * 1000);
  }

  /**
   * 停止定时清理。
   */
  onModuleDestroy() {
    if (this.purgeTimer) clearInterval(this.purgeTimer);
  }

  /**
   * 删除超过 1 天的生成文件和下载记录。
   */
  private async purgeGenerated() {
    try {
      await purgeExpiredDownloads(async (cutoff) => {
        const stale = await this.prisma.aiFile.findMany({
          where: { createdAt: { lt: cutoff } },
          select: { storedName: true },
        });
        await this.prisma.aiFile.deleteMany({ where: { createdAt: { lt: cutoff } } });
        return stale.map((row) => row.storedName);
      });
    } catch {
      // 数据库暂时不可用时跳过，下一小时再清。
    }
  }

  /**
   * 返回当前用户在指定入口下最近 20 段对话。
   * @param userId 用户主键
   * @param channel 后台或前台
   * @returns 对话及消息
   */
  async conversations(userId: string, channel: AiChannel) {
    const rows = await this.prisma.aiConversation.findMany({
      where: { userId, channel },
      orderBy: { createdAt: "desc" },
      take: 20,
      include: { messages: { orderBy: { createdAt: "asc" } } },
    });
    return rows.map((row) => ({
      id: row.id,
      title: row.title,
      channel: row.channel,
      createdAt: row.createdAt.toISOString(),
      messages: row.messages.map((message) => ({ role: message.role, content: message.content })),
    }));
  }

  /**
   * 发送一条消息，并以 SSE 事件流式返回模型输出。
   * 工具调用仍最多 6 轮；写操作只在后台且角色为管理员时开放。
   * @param user 当前用户
   * @param input 会话、消息和入口
   * @param signal 客户端断开时中止模型请求
   * @returns 会话、文本增量、工具状态和结束事件
   */
  async *chatStream(
    user: AuthUser,
    input: { conversationId?: string; message?: string; channel: AiChannel; attachments?: IncomingAttachment[] },
    signal?: AbortSignal,
  ): AsyncGenerator<ChatEvent> {
    const channel = input.channel;
    if (channel === "portal" && input.attachments?.length) throw new BadRequestException("前台只能输入文字");
    const prepared = prepareAttachments(input.message ?? "", channel === "portal" ? [] : input.attachments);
    const role = user.role as AppRole;
    let conversation = input.conversationId
      ? await this.prisma.aiConversation.findFirst({ where: { id: input.conversationId, userId: user.id, channel } })
      : null;
    if (input.conversationId && !conversation) throw new NotFoundException("会话不存在");
    if (!conversation) {
      conversation = await this.prisma.aiConversation.create({
        data: { channel, userId: user.id, title: prepared.prompt.slice(0, 24) },
      });
    }
    await this.prisma.aiMessage.create({
      data: { conversationId: conversation.id, role: "user", content: prepared.prompt },
    });
    yield { type: "conversation", conversationId: conversation.id };

    const apiKey = this.config.get<string>("AI_API_KEY")?.trim();
    if (!apiKey) {
      throw new BadRequestException("未配置 AI_API_KEY。请在仓库根目录的 .env 中设置 AI_BASE_URL、AI_API_KEY 和 AI_MODEL。");
    }

    const history = await this.prisma.aiMessage.findMany({
      where: { conversationId: conversation.id },
      orderBy: { createdAt: "asc" },
    });
    const systemPrompt = await loadSystemPrompts(this.prisma);
    const systemContent = skills.compose(systemPrompt(channel, role), prepared.prompt, skillFilterFor(channel));
    const messages: OpenAI.Chat.Completions.ChatCompletionMessageParam[] = [
      { role: "system", content: systemContent },
      ...history.map((message) => ({ role: message.role as "user" | "assistant", content: message.content })),
    ];
    if (prepared.images.length && messages.at(-1)?.role === "user") {
      messages[messages.length - 1] = {
        role: "user",
        content: [
          { type: "text", text: prepared.prompt },
          ...prepared.images.map((url) => ({ type: "image_url" as const, image_url: { url } })),
        ],
      };
    }

    const client = new OpenAI({
      apiKey,
      baseURL: this.config.get<string>("AI_BASE_URL") || "https://api.openai.com/v1",
    });
    const model = this.config.get<string>("AI_MODEL") || "gpt-4o-mini";
    const caps = aiToolCaps(user);
    const tools = buildToolSchemas(channel, role, caps);
    let reply = "";
    let saved = false;
    const usage = emptyUsage();
    const finish = (): ChatEvent => ({ type: "done", usage: usageReport(usage, model) });

    /**
     * 把已经流式输出的助手回复写入会话。重复调用只写一次。
     */
    const saveReply = async () => {
      if (saved || !reply.trim()) return;
      saved = true;
      await this.prisma.aiMessage.create({
        data: { conversationId: conversation.id, role: "assistant", content: reply },
      });
    };

    try {
      let finished = false;
      for (let round = 0; round < 6; round += 1) {
        if (signal?.aborted) {
          await saveReply();
          yield finish();
          return;
        }
        let stream: AsyncIterable<OpenAI.Chat.Completions.ChatCompletionChunk>;
        try {
          stream = await client.chat.completions.create(
            {
              model,
              temperature: 0.2,
              messages,
              tools: tools.length ? tools : undefined,
              stream: true,
              stream_options: { include_usage: true },
            },
            { signal },
          );
        } catch (error) {
          if (prepared.images.length && visionRejected(error)) {
            throw new BadRequestException("当前模型不能识别图片。请改用 CSV 或 Excel 模板，或在文字里写明 SKU 和数量。");
          }
          throw error;
        }
        let roundText = "";
        const pending = new Map<number, PendingToolCall>();
        for await (const chunk of stream) {
          if (signal?.aborted) break;
          const delta = chunk.choices[0]?.delta;
          if (delta?.content) {
            if (!roundText && reply && !reply.endsWith("\n")) {
              reply += "\n\n";
              yield { type: "delta", text: "\n\n" };
            }
            roundText += delta.content;
            reply += delta.content;
            yield { type: "delta", text: delta.content };
          }
          absorbUsage(usage, chunk.usage);
          for (const call of delta?.tool_calls ?? []) {
            const current = pending.get(call.index) ?? { id: "", name: "", arguments: "" };
            if (call.id) current.id = call.id;
            if (call.function?.name) current.name += call.function.name;
            if (call.function?.arguments) current.arguments += call.function.arguments;
            pending.set(call.index, current);
          }
        }
        if (signal?.aborted) {
          await saveReply();
          yield finish();
          return;
        }
        const calls = [...pending.entries()]
          .sort((left, right) => left[0] - right[0])
          .map(([, call], index) => ({ ...call, id: call.id || `call_${round}_${index}` }));
        if (!calls.length) {
          if (!reply.trim()) {
            reply = "已完成。";
            yield { type: "delta", text: reply };
          }
          finished = true;
          break;
        }
        messages.push({
          role: "assistant",
          content: roundText || null,
          tool_calls: calls.map((call) => ({
            id: call.id,
            type: "function" as const,
            function: { name: call.name, arguments: call.arguments || "{}" },
          })),
        });
        for (const call of calls) {
          yield { type: "tool", id: call.id, name: call.name, status: "running" };
          const executed = await this.executeTool(call, user, conversation.id, channel, role);
          yield {
            type: "tool",
            id: call.id,
            name: call.name,
            status: executed.status,
            result: toolSummary(executed.result),
          };
          messages.push({ role: "tool", tool_call_id: call.id, content: JSON.stringify(executed.result) });
        }
      }
      if (!finished && !signal?.aborted) throw new BadRequestException("AI 工具调用次数过多");
      await saveReply();
      if (!signal?.aborted) yield finish();
    } catch (error) {
      await saveReply().catch(() => undefined);
      if (usage.promptTokens || usage.completionTokens) yield finish();
      if (signal?.aborted) return;
      if (error instanceof BadRequestException || error instanceof NotFoundException) throw error;
      throw new BadRequestException(error instanceof Error ? error.message : "AI 调用失败");
    }
  }

  /**
   * 执行流式响应里累计好的一次工具调用，并记下结果。
   * 参数无法解析时不抛出，改记为失败，保证每个工具调用都有一条结果。
   * @param call 累计后的工具调用
   * @param user 当前用户
   * @param conversationId 所属会话
   * @param channel 对话入口
   * @param role 当前用户角色
   * @returns 执行状态和结果
   */
  private async executeTool(
    call: PendingToolCall,
    user: AuthUser,
    conversationId: string,
    channel: AiChannel,
    role: AppRole,
  ) {
    let args: Record<string, unknown> = {};
    let result: unknown;
    let status: "ok" | "error" = "ok";
    try {
      const parsed = JSON.parse(call.arguments || "{}") as unknown;
      args = parsed && typeof parsed === "object" && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : {};
      if (!call.name) throw new BadRequestException("工具名为空");
      const caps = aiToolCaps(user);
      if (!isToolAllowed(channel, role, call.name, caps)) {
        throw new BadRequestException("没有权限执行此操作");
      }
      assertWriteToolCaps(call.name, args, caps);
      result = await this.runTool(call.name, args, user, conversationId);
    } catch (error) {
      status = "error";
      result = { ok: false, error: error instanceof Error ? error.message : "工具执行失败" };
    }
    await this.prisma.aiToolCall.create({
      data: {
        conversationId,
        name: call.name,
        arguments: args as object,
        result: result as object,
        status,
      },
    });
    return { status, result };
  }

  /**
   * 执行一个库存工具。查询直接读服务，出入库走库存单据，来源记为 ai。
   * @param name 工具名
   * @param args 模型给出的参数
   * @param user 当前用户
   * @param conversationId 所属会话
   * @returns 工具结果
   */
  private async runTool(name: string, args: Record<string, unknown>, user: AuthUser, conversationId: string) {
    const caps = aiToolCaps(user);
    if (!READ_TOOLS.has(name) && !isToolAllowed("admin", user.role, name, caps)) {
      throw new BadRequestException("没有权限执行此操作");
    }
    assertWriteToolCaps(name, args, caps);
    const scope = tenantScope(user);
    if (name === "search_items") return this.items.list(String(args.query ?? ""), scope);
    if (name === "get_stock" || name === "explain_planning") return this.explain(String(args.sku ?? ""), scope);
    if (name === "list_transactions") return this.inventory.transactions(String(args.sku ?? ""), scope);
    if (name === "get_reorder_suggestions") return (await this.inventory.overview(scope)).suggestions;
    if (name === "list_exceptions") return listExceptions(this.prisma, requireCompanyId(scope));
    if (name === "suggest_replenishment") return this.suggestReplenishment(scope);
    if (name === "list_purchase_orders") return this.purchasing.list(scope);
    if (name === "list_sales_orders") return this.sales.list(scope);
    if (name === "list_customer_aging") return this.finance.customerAging(scope);
    if (name === "list_supplier_aging") return this.finance.supplierAging(scope);
    if (name === "create_purchase_draft") return this.createPurchaseDraft(args, user);
    if (name === "simulate_plan") return this.simulatePlan(args, scope);
    if (name === "compare_forecast_methods") return this.planning.compareMethods(String(args.sku ?? ""), scope);
    if (name === "audit_master_data") return auditMasterData(this.prisma, requireCompanyId(scope));
    if (name === "post_stock_batch") return this.postBatch(args, user, conversationId);
    if (name === "create_download") return this.createDownload(args, user.id);
    const sku = String(args.sku ?? "");
    const quantity = Number(args.quantity);
    const note = args.note ? String(args.note) : "AI 办理";
    const type = name === "create_inbound" ? "inbound" : name === "create_outbound" ? "outbound" : "adjust";
    return this.inventory.createDocument({
      type,
      source: "ai",
      note,
      lines: [{ sku, qty: quantity }],
      userId: user.id,
      conversationId,
      scope,
    });
  }

  /**
   * 把多行明细过账成一张入库或出库单。
   * @param args 类型、备注和明细
   * @param user 当前用户
   * @param conversationId 所属会话
   * @returns 已过账的单据
   */
  private async postBatch(args: Record<string, unknown>, user: AuthUser, conversationId: string) {
    const type = args.type === "outbound" ? "outbound" : args.type === "inbound" ? "inbound" : null;
    if (!type) throw new BadRequestException("批量办理的类型只能是 inbound 或 outbound");
    if (!Array.isArray(args.lines) || !args.lines.length || args.lines.length > 100) {
      throw new BadRequestException("一次请提交 1 到 100 行明细");
    }
    const lines = args.lines.map((line) => {
      const row = line && typeof line === "object" ? (line as { sku?: unknown; quantity?: unknown }) : {};
      const quantity = Number(row.quantity);
      if (!row.sku || !Number.isFinite(quantity) || quantity <= 0) throw new BadRequestException("每一行都需要 SKU 和大于 0 的数量");
      return { sku: String(row.sku), qty: quantity };
    });
    return this.inventory.createDocument({
      type,
      source: "ai",
      note: args.note ? String(args.note) : "AI 按附件批量办理",
      lines,
      userId: user.id,
      conversationId,
      scope: tenantScope(user),
    });
  }

  /**
   * 生成报告、表格或演示文稿，并记下下载记录。
   * @param args 文件名、格式和正文
   * @param userId 当前用户
   * @returns 下载所需的文件编号和文件名
   */
  private async createDownload(args: Record<string, unknown>, userId: string) {
    const id = `file_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
    const written = await writeDownload(id, {
      filename: typeof args.filename === "string" ? args.filename : undefined,
      format: typeof args.format === "string" ? args.format : undefined,
      title: typeof args.title === "string" ? args.title : undefined,
      content: typeof args.content === "string" ? args.content : undefined,
      rows: args.rows,
      slides: args.slides,
    });
    const saved = await this.prisma.aiFile.create({
      data: { userId, filename: written.filename, mime: written.mime, storedName: written.storedName },
    });
    return { fileId: saved.id, filename: saved.filename, format: written.storedName.split(".").pop() };
  }

  /**
   * 读取当前用户的一份生成文件。
   * @param userId 当前用户
   * @param id 文件主键
   * @returns 文件记录
   */
  async findFile(userId: string, id: string) {
    const file = await this.prisma.aiFile.findFirst({ where: { id, userId } });
    if (!file) throw new NotFoundException("文件不存在");
    return file;
  }

  /**
   * 汇总一个 SKU 的库存和计划结果，并写成再订货点公式说明。
   * @param sku 物料编码
   * @param scope 租户范围
   * @returns 库存、快照和文字解释
   */
  private async explain(sku: string, scope?: ReturnType<typeof tenantScope>) {
    if (!scope?.companyId) throw new BadRequestException("请先加入公司");
    const found = await this.prisma.item.findUnique({
      where: { companyId_sku: { companyId: scope.companyId, sku } },
    });
    if (!found) throw new NotFoundException(`物料不存在：${sku}`);
    const detail = await this.items.get(found.id, scope);
    return {
      sku: detail.sku,
      name: detail.name,
      onHand: detail.onHand,
      available: detail.available,
      allocated: detail.allocated,
      inTransit: detail.inTransit,
      openPurchaseQty: detail.openPurchaseQty,
      openSalesQty: detail.openSalesQty,
      belowReorder: detail.belowReorder,
      policy: detail.policy,
      snapshot: detail.snapshot,
      meaning: detail.snapshot
        ? `再订货点 ${detail.snapshot.reorderPoint.toFixed(2)} = 提前期需求 ${detail.snapshot.leadTimeDemand.toFixed(2)} + 安全库存 ${detail.snapshot.safetyStock.toFixed(2)}。建议每次订货 ${detail.snapshot.eoq.toFixed(2)}。占用 ${detail.allocated}，在途 ${detail.inTransit}，未发销售 ${detail.openSalesQty}，未收采购 ${detail.openPurchaseQty}。`
        : "还没有计划快照。",
    };
  }

  /**
   * 把需要补货的物料按主供应商归组。缺口含占用。只给建议，不生成单据。
   * @returns 分组后的补货建议
   */
  private async suggestReplenishment(scope?: ReturnType<typeof tenantScope>) {
    const items = await this.items.list(undefined, scope);
    const groups = new Map<string, { supplier: string; supplierCode: string | null; lines: Array<Record<string, unknown>> }>();
    for (const item of items) {
      if (!item.belowReorder) continue;
      const supplier = item.supplier?.name ?? "未指定供应商";
      const gap = item.snapshot
        ? Math.max(0, replenishmentGap(item.snapshot.reorderPoint, item.onHand, item.inTransit, item.allocated))
        : null;
      const suggestedQty = item.snapshot ? Math.ceil(Math.max(gap ?? 0, item.snapshot.eoq)) : null;
      const bucket = groups.get(supplier) ?? { supplier, supplierCode: item.supplier?.code ?? null, lines: [] };
      bucket.lines.push({
        sku: item.sku,
        name: item.name,
        onHand: item.onHand,
        allocated: item.allocated,
        inTransit: item.inTransit,
        reorderPoint: item.snapshot?.reorderPoint ?? null,
        gap,
        suggestedQty,
      });
      groups.set(supplier, bucket);
    }
    return { saved: false, groups: [...groups.values()] };
  }

  /**
   * 按模型给出的明细生成草稿采购订单。
   * @param args 供应商和明细
   * @param user 当前用户
   * @returns 草稿订单
   */
  private async createPurchaseDraft(args: Record<string, unknown>, user: AuthUser) {
    if (!Array.isArray(args.lines) || !args.lines.length) throw new BadRequestException("至少需要一行明细");
    const lines = args.lines.map((line) => {
      const row = line && typeof line === "object" ? (line as { sku?: unknown; quantity?: unknown; price?: unknown }) : {};
      const quantity = Number(row.quantity);
      if (!row.sku || !Number.isFinite(quantity) || quantity <= 0) throw new BadRequestException("每一行都需要 SKU 和大于 0 的数量");
      return {
        sku: String(row.sku),
        qty: quantity,
        price: row.price == null ? undefined : Number(row.price),
      };
    });
    return this.purchasing.createDraftFromSuggestion(
      String(args.supplierCode ?? ""),
      lines,
      user.id,
      tenantScope(user),
    );
  }

  /**
   * 试算提前期或需求变化后的补货参数。两个假设都缺时拒绝。
   * @param args 物料编码、提前期天数和需求倍数
   * @param scope 租户范围
   * @returns 当前快照与试算结果
   */
  private simulatePlan(args: Record<string, unknown>, scope?: ReturnType<typeof tenantScope>) {
    const leadTimeDays = args.leadTimeDays == null ? undefined : Number(args.leadTimeDays);
    const demandFactor = args.demandFactor == null ? undefined : Number(args.demandFactor);
    if (leadTimeDays == null && demandFactor == null) {
      throw new BadRequestException("请给出提前期天数或需求倍数");
    }
    return this.planning.simulate(String(args.sku ?? ""), { leadTimeDays, demandFactor }, scope);
  }
}

/**
 * DeepSeek 闲时单价，单位是美元 / 百万 token。忙时为两倍。
 * 忙时是周一到周五 UTC 01:00–04:00 和 06:00–10:00，未扣除中国法定假日。
 */
const OFF_PEAK_USD_PER_MILLION = {
  flash: { hit: 0.003, miss: 0.15, output: 0.6 },
  pro: { hit: 0.022, miss: 0.66, output: 1.98 },
};

function emptyUsage(): UsageBucket {
  return { promptTokens: 0, completionTokens: 0, cacheHitTokens: 0, cacheMissTokens: 0 };
}

/**
 * 把一轮模型返回的用量累加进本次用户消息。一次回复可能包含多轮工具调用。
 * @param bucket 本次累计用量
 * @param usage 模型本轮用量，缺失时忽略
 */
function absorbUsage(bucket: UsageBucket, usage: OpenAI.Completions.CompletionUsage | null | undefined) {
  if (!usage) return;
  const extra = usage as OpenAI.Completions.CompletionUsage & {
    prompt_cache_hit_tokens?: number;
    prompt_cache_miss_tokens?: number;
  };
  const prompt = usage.prompt_tokens ?? 0;
  const completion = usage.completion_tokens ?? 0;
  const hit = extra.prompt_cache_hit_tokens ?? usage.prompt_tokens_details?.cached_tokens ?? 0;
  let miss = extra.prompt_cache_miss_tokens ?? Math.max(0, prompt - hit);
  if (hit + miss === 0 && prompt > 0) miss = prompt;
  bucket.promptTokens += prompt;
  bucket.completionTokens += completion;
  bucket.cacheHitTokens += hit;
  bucket.cacheMissTokens += miss;
}

/**
 * 按 DeepSeek 当前价目估算本次花费。非 DeepSeek 模型只返回 token，不估算金额。
 * @param bucket 本次累计用量
 * @param model 实际请求的模型名
 * @param now 用于判断忙时或闲时的时间
 * @returns 输入、输出 token 和美元花费
 */
function usageReport(bucket: UsageBucket, model: string, now = new Date()) {
  return {
    promptTokens: bucket.promptTokens,
    completionTokens: bucket.completionTokens,
    costUsd: deepseekCost(bucket, model, now),
  };
}

/**
 * 判断当前是否落在 DeepSeek 的忙时。
 * @param now 当前时间
 * @returns 忙时为 true
 */
function isDeepseekPeak(now: Date) {
  const day = now.getUTCDay();
  if (day === 0 || day === 6) return false;
  const minutes = now.getUTCHours() * 60 + now.getUTCMinutes();
  return (minutes >= 60 && minutes < 240) || (minutes >= 360 && minutes < 600);
}

/**
 * 计算 DeepSeek 模型的美元花费。缓存命中和未命中分开计价。
 * @param bucket 本次累计用量
 * @param model 实际请求的模型名
 * @param now 用于判断忙时或闲时的时间
 * @returns 美元金额；无法识别模型时为 null
 */
function deepseekCost(bucket: UsageBucket, model: string, now: Date) {
  const name = model.toLowerCase();
  if (!name.includes("deepseek")) return null;
  const rate = name.includes("pro") ? OFF_PEAK_USD_PER_MILLION.pro : OFF_PEAK_USD_PER_MILLION.flash;
  const peak = isDeepseekPeak(now) ? 2 : 1;
  const cost =
    ((bucket.cacheHitTokens * rate.hit + bucket.cacheMissTokens * rate.miss + bucket.completionTokens * rate.output) * peak) /
    1_000_000;
  return Math.round(cost * 1e8) / 1e8;
}

/**
 * 只把气泡下方需要展示的字段从工具结果里挑出来。
 * @param result 工具返回值
 * @returns 单据号、错误或 SKU
 */
function toolSummary(result: unknown): { docNo?: string; error?: string; sku?: string; fileId?: string; filename?: string; lineCount?: number } {
  if (!result || typeof result !== "object") return {};
  const row = result as Record<string, unknown>;
  return {
    docNo: typeof row.docNo === "string" ? row.docNo : undefined,
    error: typeof row.error === "string" ? row.error : undefined,
    sku: typeof row.sku === "string" ? row.sku : undefined,
    fileId: typeof row.fileId === "string" ? row.fileId : undefined,
    filename: typeof row.filename === "string" ? row.filename : undefined,
    lineCount: Array.isArray(row.lines) ? row.lines.length : undefined,
  };
}

/**
 * 判断模型是否因为不支持图片而拒绝了这次请求。
 * @param error 模型接口抛出的错误
 * @returns 像是图片能力不支持时为 true
 */
function visionRejected(error: unknown) {
  const text = error instanceof Error ? error.message : "";
  return /image|vision|multimodal|image_url/i.test(text);
}

/** 从登录用户抽出 AI 写工具所需的公司权限。 */
function aiToolCaps(user: AuthUser): AiToolCaps {
  return {
    canInbound: user.canInbound,
    canOutbound: user.canOutbound,
    canPurchase: user.canPurchase,
    canAdjust: user.canAdjust,
  };
}

/**
 * 写工具在入口校验通过后，再按 can* 与批量类型细查（与库存 HTTP 接口一致）。
 */
function assertWriteToolCaps(name: string, args: Record<string, unknown>, caps: AiToolCaps) {
  if (name === "post_stock_batch") {
    const type = String(args.type ?? "");
    if (!batchStockPermitted(type, caps)) {
      throw new BadRequestException("没有权限执行此操作");
    }
    return;
  }
  if (
    name === "create_inbound" ||
    name === "create_outbound" ||
    name === "adjust_stock" ||
    name === "create_purchase_draft"
  ) {
    if (!isToolAllowed("admin", "viewer", name, caps)) {
      throw new BadRequestException("没有权限执行此操作");
    }
  }
}
