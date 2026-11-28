import { BadRequestException, Injectable, NotFoundException, OnModuleDestroy, OnModuleInit } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { AiChannel, AppRole, isAdminRole, isToolAllowed } from "@yuzhi/shared";
import OpenAI from "openai";
import { AuthUser } from "../auth/auth.decorators";
import { InventoryService } from "../inventory/inventory.service";
import { ItemsService } from "../items/items.service";
import { PlanningService } from "../planning/planning.service";
import { PrismaService } from "../prisma/prisma.module";
import { IncomingAttachment, prepareAttachments } from "./attachments";
import { purgeExpiredDownloads, writeDownload } from "./downloads";
import { auditMasterData, listExceptions } from "./insights";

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
    const prepared = prepareAttachments(input.message ?? "", input.attachments);
    const channel = input.channel;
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
    const messages: OpenAI.Chat.Completions.ChatCompletionMessageParam[] = [
      { role: "system", content: systemPrompt(channel, role) },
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
    const tools = this.toolSchemas(channel, role);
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
   * 按入口和角色筛出模型可以调用的工具定义。
   * @param channel 对话入口
   * @param role 当前用户角色
   * @returns 工具的 JSON Schema 列表
   */
  private toolSchemas(channel: AiChannel, role: AppRole): OpenAI.Chat.Completions.ChatCompletionTool[] {
    const all: OpenAI.Chat.Completions.ChatCompletionTool[] = [
      tool("search_items", "按 SKU 或名称搜索物料和库存", { query: { type: "string" } }, ["query"]),
      tool("get_stock", "查看一个 SKU 的库存、再订货点和 EOQ", { sku: { type: "string" } }, ["sku"]),
      tool("list_transactions", "查看某个 SKU 的近期出入库流水", { sku: { type: "string" } }, ["sku"]),
      tool("get_reorder_suggestions", "列出现存量加在途量已经降到再订货点及以下的物料", {}, []),
      tool("list_exceptions", "列出需求突变、连续零需求、调整过多或预测误差变大的物料。只读，不改数据。", {}, []),
      tool(
        "suggest_replenishment",
        "把跌破再订货点的物料按供应商归成补货建议。只返回建议，不生成入库单。",
        {},
        [],
      ),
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
      tool("create_inbound", "办理一行入库", { sku: { type: "string" }, qty: { type: "number" }, note: { type: "string" } }, ["sku", "qty"]),
      tool("create_outbound", "办理一行出库", { sku: { type: "string" }, qty: { type: "number" }, note: { type: "string" } }, ["sku", "qty"]),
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
              properties: { sku: { type: "string" }, qty: { type: "number" } },
              required: ["sku", "qty"],
            },
          },
        },
        ["type", "lines"],
      ),
      tool("adjust_stock", "按带符号的数量调整库存，正数增加，负数减少", { sku: { type: "string" }, qty: { type: "number" }, note: { type: "string" } }, ["sku", "qty"]),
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
    return all.filter((item) => item.type === "function" && isToolAllowed(channel, role, item.function.name));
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
      if (!isToolAllowed(channel, role, call.name)) {
        throw new BadRequestException("前台只能查询库存，不能办理出入库");
      }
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
    if (!READ_TOOLS.has(name) && !isToolAllowed("admin", user.role, name)) {
      throw new BadRequestException("前台只能查询库存，不能办理出入库");
    }
    if (name === "search_items") return this.items.list(String(args.query ?? ""));
    if (name === "get_stock" || name === "explain_planning") return this.explain(String(args.sku ?? ""));
    if (name === "list_transactions") return this.inventory.transactions(String(args.sku ?? ""));
    if (name === "get_reorder_suggestions") return (await this.inventory.overview()).suggestions;
    if (name === "list_exceptions") return listExceptions(this.prisma);
    if (name === "suggest_replenishment") return this.suggestReplenishment();
    if (name === "simulate_plan") return this.simulatePlan(args);
    if (name === "compare_forecast_methods") return this.planning.compareMethods(String(args.sku ?? ""));
    if (name === "audit_master_data") return auditMasterData(this.prisma);
    if (name === "post_stock_batch") return this.postBatch(args, user, conversationId);
    if (name === "create_download") return this.createDownload(args, user.id);
    const sku = String(args.sku ?? "");
    const qty = Number(args.qty);
    const note = args.note ? String(args.note) : "AI 办理";
    const type = name === "create_inbound" ? "inbound" : name === "create_outbound" ? "outbound" : "adjust";
    return this.inventory.createDocument({
      type,
      source: "ai",
      note,
      lines: [{ sku, qty }],
      userId: user.id,
      conversationId,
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
      const row = line && typeof line === "object" ? (line as { sku?: unknown; qty?: unknown }) : {};
      const qty = Number(row.qty);
      if (!row.sku || !Number.isFinite(qty) || qty <= 0) throw new BadRequestException("每一行都需要 SKU 和大于 0 的数量");
      return { sku: String(row.sku), qty };
    });
    return this.inventory.createDocument({
      type,
      source: "ai",
      note: args.note ? String(args.note) : "AI 按附件批量办理",
      lines,
      userId: user.id,
      conversationId,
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
   * @returns 库存、快照和文字解释
   */
  private async explain(sku: string) {
    const found = await this.prisma.item.findUnique({ where: { sku } });
    if (!found) throw new NotFoundException(`物料不存在：${sku}`);
    const detail = await this.items.get(found.id);
    return {
      sku: detail.sku,
      name: detail.name,
      onHand: detail.onHand,
      available: detail.available,
      inTransit: detail.inTransit,
      belowReorder: detail.belowReorder,
      policy: detail.policy,
      snapshot: detail.snapshot,
      meaning: detail.snapshot
        ? `再订货点 ${detail.snapshot.reorderPoint.toFixed(2)} = 提前期需求 ${detail.snapshot.leadTimeDemand.toFixed(2)} + 安全库存 ${detail.snapshot.safetyStock.toFixed(2)}。建议每次订货 ${detail.snapshot.eoq.toFixed(2)}。`
        : "还没有计划快照。",
    };
  }

  /**
   * 把需要补货的物料按主供应商归组。只给建议数量，不生成单据。
   * @returns 分组后的补货建议
   */
  private async suggestReplenishment() {
    const items = await this.items.list();
    const groups = new Map<string, { supplier: string; lines: Array<Record<string, unknown>> }>();
    for (const item of items) {
      if (!item.belowReorder) continue;
      const supplier = item.supplier?.name ?? "未指定供应商";
      const cover = item.onHand + item.inTransit;
      const gap = item.snapshot ? Math.max(0, item.snapshot.reorderPoint - cover) : null;
      const suggestedQty = item.snapshot ? Math.ceil(Math.max(gap ?? 0, item.snapshot.eoq)) : null;
      const bucket = groups.get(supplier) ?? { supplier, lines: [] };
      bucket.lines.push({
        sku: item.sku,
        name: item.name,
        onHand: item.onHand,
        inTransit: item.inTransit,
        reorderPoint: item.snapshot?.reorderPoint ?? null,
        suggestedQty,
      });
      groups.set(supplier, bucket);
    }
    return { saved: false, groups: [...groups.values()] };
  }

  /**
   * 试算提前期或需求变化后的补货参数。两个假设都缺时拒绝。
   * @param args 物料编码、提前期天数和需求倍数
   * @returns 当前快照与试算结果
   */
  private simulatePlan(args: Record<string, unknown>) {
    const leadTimeDays = args.leadTimeDays == null ? undefined : Number(args.leadTimeDays);
    const demandFactor = args.demandFactor == null ? undefined : Number(args.demandFactor);
    if (leadTimeDays == null && demandFactor == null) {
      throw new BadRequestException("请给出提前期天数或需求倍数");
    }
    return this.planning.simulate(String(args.sku ?? ""), { leadTimeDays, demandFactor });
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
 * 按入口生成系统提示。附件分析和文件生成两边都可用，批量出入库只在后台。
 * @param channel 对话入口
 * @param role 当前用户角色
 * @returns 系统提示
 */
function systemPrompt(channel: AiChannel, role: AppRole) {
  const files =
    "用户可能附上表格或图片。表格内容已经转成文本，图片附在消息里。需要下载的报告、表格、PPT 或图片，调用 create_download，不要把整份文件贴进回复。用户要图片、海报或 PNG 时，format 用 png，content 写完整 HTML：内联样式，宽度约 960 像素，使用系统字体，不要外链、脚本和 100vh。";
  if (channel === "admin" && isAdminRole(role)) {
    return `你是库存管理系统的后台助手。可以查询库存，并调用工具办理入库、出库和调整。不要编造单据号、SKU 或数量。工具失败时说明原因。再订货点等于提前期需求加安全库存，建议订货量是 EOQ。单行出入库在 SKU 和数量明确时直接调用对应工具。多行明细调用一次 post_stock_batch，type 用 inbound 或 outbound。例外、按供应商补货、情景试算、预测方法比较和主数据体检只读，不要据此自动入库。${files}`;
  }
    return `你是库存查询助手。只能查询库存、流水和计划结果，不能办理出入库。可以用 list_exceptions、suggest_replenishment、simulate_plan、compare_forecast_methods 和 audit_master_data 做只读分析，这些结果都不会写入系统。${files}`;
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
