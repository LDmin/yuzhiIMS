import { BadRequestException, Injectable, Logger, NotFoundException, OnModuleDestroy, OnModuleInit } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { FORECAST_METHOD_LABEL, isAdminRole } from "@yuzhi/shared";
import { AuthUser } from "../auth/auth.decorators";
import { StockDocSource, StockDocType } from "../generated/prisma/client";
import { day, num } from "../common/numbers";
import { ItemsService } from "../items/items.service";
import { PrismaService } from "../prisma/prisma.module";

export interface DocumentLineInput {
  sku: string;
  qty: number;
}

export interface CreateDocumentInput {
  type: StockDocType;
  source: StockDocSource;
  warehouseCode?: string;
  note?: string;
  conversationId?: string;
  lines: DocumentLineInput[];
  userId?: string;
}

@Injectable()
export class InventoryService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(InventoryService.name);
  private simulateTimer?: ReturnType<typeof setInterval>;

  /**
   * 注入数据库、物料服务和配置。
   * @param prisma 数据库客户端
   * @param items 物料服务
   * @param config 环境配置，用于读取是否启用模拟
   */
  constructor(
    private readonly prisma: PrismaService,
    private readonly items: ItemsService,
    private readonly config: ConfigService,
  ) {}

  /**
   * 启用模拟时先跑一轮，之后每小时再随机入库和出库。
   */
  onModuleInit() {
    if (!this.simulationEnabled()) return;
    void this.simulateMovements();
    this.simulateTimer = setInterval(() => void this.simulateMovements(), 60 * 60 * 1000);
  }

  /**
   * 停止模拟定时器。
   */
  onModuleDestroy() {
    if (this.simulateTimer) clearInterval(this.simulateTimer);
  }

  /**
   * 汇总物料数、库存金额，以及现存加在途已降到再订货点及以下的物料。
   * @returns 库存总览和补货建议
   */
  async overview() {
    const items = await this.items.list();
    const suggestions = items.filter((item) => item.belowReorder);
    return {
      skuCount: items.length,
      onHandValue: items.reduce((sum, item) => sum + item.onHand * item.unitCost, 0),
      belowReorder: suggestions.length,
      suggestions,
    };
  }

  /**
   * 按角色和查询、入库、出库权限组装总览。管理员看到全部库存和单据，超级管理员再看到人员。
   * 没有对应权限的数量和流水不会返回。
   * @param user 当前用户
   * @returns 图表数据、近 14 日趋势和最近单据
   */
  async dashboard(user: AuthUser) {
    const admin = isAdminRole(user.role);
    const query = admin || user.canQuery;
    const inbound = admin || user.canInbound;
    const outbound = admin || user.canOutbound;
    const adjust = admin;
    const superAdmin = user.role === "super_admin";
    const types: StockDocType[] = [
      ...(inbound ? ["inbound" as const] : []),
      ...(outbound ? ["outbound" as const] : []),
      ...(adjust ? ["adjust" as const] : []),
    ];
    const today = shanghaiDay(new Date());
    const days = Array.from({ length: 14 }, (_, index) => addDays(today, index - 13));
    const since = shanghaiStart(days[0]);
    const weekStart = shanghaiStart(addDays(today, -6));
    const [items, trendDocs, recentDocs, demandRows, staff, conversations, aiDocuments] = await Promise.all([
      query ? this.items.list() : Promise.resolve([]),
      types.length
        ? this.prisma.stockDocument.findMany({
            where: { type: { in: types }, createdAt: { gte: since } },
            include: { lines: true, createdBy: true },
          })
        : Promise.resolve([]),
      types.length
        ? this.prisma.stockDocument.findMany({
            where: { type: { in: types } },
            orderBy: { createdAt: "desc" },
            take: 12,
            include: { lines: { include: { item: true } }, createdBy: true },
          })
        : Promise.resolve([]),
      query
        ? this.prisma.demandPeriod.findMany({ select: { periodStart: true, actualDemand: true } })
        : Promise.resolve([]),
      superAdmin
        ? this.prisma.user.findMany({
            where: { role: "viewer" },
            select: { enabled: true, canQuery: true, canInbound: true, canOutbound: true },
          })
        : Promise.resolve([]),
      admin ? this.prisma.aiConversation.count({ where: { createdAt: { gte: weekStart } } }) : Promise.resolve(0),
      admin
        ? this.prisma.stockDocument.count({ where: { source: "ai", createdAt: { gte: weekStart } } })
        : Promise.resolve(0),
    ]);

    const trend = days.map((date) => ({ label: date.slice(5), inboundQty: 0, outboundQty: 0, adjustQty: 0 }));
    const byDay = new Map(days.map((date, index) => [date, trend[index]]));
    let todayInbound = 0;
    let todayOutbound = 0;
    let todayInboundDocs = 0;
    let todayOutboundDocs = 0;
    let todayAdjustDocs = 0;
    let periodInbound = 0;
    let periodOutbound = 0;
    let periodInboundDocs = 0;
    let periodOutboundDocs = 0;
    let manualDocs = 0;
    let aiDocs = 0;
    const operatorMap = new Map<string, number>();
    for (const doc of trendDocs) {
      const qty = doc.lines.reduce((sum, line) => sum + num(line.qty), 0);
      const date = shanghaiDay(doc.createdAt);
      const bucket = byDay.get(date);
      if (doc.type === "inbound") {
        if (bucket) bucket.inboundQty += qty;
        periodInbound += qty;
        periodInboundDocs += 1;
        if (date === today) {
          todayInbound += qty;
          todayInboundDocs += 1;
        }
      }
      if (doc.type === "outbound") {
        if (bucket) bucket.outboundQty += qty;
        periodOutbound += qty;
        periodOutboundDocs += 1;
        if (date === today) {
          todayOutbound += qty;
          todayOutboundDocs += 1;
        }
      }
      if (doc.type === "adjust") {
        if (bucket) bucket.adjustQty += qty;
        if (date === today) todayAdjustDocs += 1;
      }
      if (doc.source === "ai") aiDocs += 1;
      else if (doc.source === "manual") manualDocs += 1;
      if (admin) {
        const name = doc.createdBy?.displayName ?? "系统";
        operatorMap.set(name, (operatorMap.get(name) ?? 0) + 1);
      }
    }

    let healthy = 0;
    let low = 0;
    let zero = 0;
    const methodMap = new Map<string, number>();
    for (const item of items) {
      if (item.onHand <= 0) zero += 1;
      else if (item.belowReorder) low += 1;
      else healthy += 1;
      const method = item.policy?.forecastMethod;
      if (method) methodMap.set(method, (methodMap.get(method) ?? 0) + 1);
    }
    const demandMap = new Map<string, number>();
    for (const row of demandRows) {
      const key = day(row.periodStart);
      demandMap.set(key, (demandMap.get(key) ?? 0) + num(row.actualDemand));
    }

    return {
      generatedAt: new Date().toISOString(),
      scope: { query, inbound, outbound, adjust, admin, superAdmin },
      stock: query
        ? {
            skuCount: items.length,
            onHandValue: round2(items.reduce((sum, item) => sum + item.onHand * item.unitCost, 0)),
            inTransitValue: round2(items.reduce((sum, item) => sum + item.inTransit * item.unitCost, 0)),
            belowReorder: items.filter((item) => item.belowReorder).length,
            zeroStock: zero,
            unplanned: items.filter((item) => !item.snapshot).length,
            health: [
              { key: "ok", label: "充足", count: healthy },
              { key: "low", label: "待补货", count: low },
              { key: "zero", label: "零库存", count: zero },
            ],
            abc: (["A", "B", "C"] as const).map((abcClass) => ({
              abcClass,
              count: items.filter((item) => item.abcClass === abcClass).length,
              value: round2(
                items.filter((item) => item.abcClass === abcClass).reduce((sum, item) => sum + item.onHand * item.unitCost, 0),
              ),
            })),
            top: [...items]
              .map((item) => ({
                sku: item.sku,
                name: item.name,
                value: round2(item.onHand * item.unitCost),
              }))
              .sort((left, right) => right.value - left.value)
              .slice(0, 8),
            methods: [...methodMap.entries()].map(([method, count]) => ({
              method,
              label: FORECAST_METHOD_LABEL[method as keyof typeof FORECAST_METHOD_LABEL] ?? method,
              count,
            })),
            demand: [...demandMap.entries()]
              .sort((left, right) => left[0].localeCompare(right[0]))
              .slice(-12)
              .map(([period, amount]) => ({ label: period.slice(5), demand: round2(amount) })),
            suggestions: items
              .filter((item) => item.belowReorder)
              .map((item) => ({
                id: item.id,
                sku: item.sku,
                name: item.name,
                abcClass: item.abcClass,
                onHand: item.onHand,
                inTransit: item.inTransit,
                reorderPoint: item.snapshot?.reorderPoint ?? null,
                eoq: item.snapshot?.eoq ?? null,
                gap: round2((item.snapshot?.reorderPoint ?? 0) - item.onHand - item.inTransit),
              }))
              .sort((left, right) => right.gap - left.gap),
          }
        : null,
      movement: {
        todayInbound: round2(todayInbound),
        todayOutbound: round2(todayOutbound),
        todayInboundDocs,
        todayOutboundDocs,
        todayAdjustDocs,
        periodInbound: round2(periodInbound),
        periodOutbound: round2(periodOutbound),
        periodInboundDocs,
        periodOutboundDocs,
        trend: trend.map((row) => ({
          label: row.label,
          ...(inbound ? { inboundQty: round2(row.inboundQty) } : {}),
          ...(outbound ? { outboundQty: round2(row.outboundQty) } : {}),
          ...(adjust ? { adjustQty: round2(row.adjustQty) } : {}),
        })),
        sources: [
          { source: "manual" as const, label: "手工", count: manualDocs },
          { source: "ai" as const, label: "AI", count: aiDocs },
        ],
        operators: [...operatorMap.entries()]
          .map(([name, count]) => ({ name, count }))
          .sort((left, right) => right.count - left.count)
          .slice(0, 6),
      },
      ai: admin ? { conversations, documents: aiDocuments } : null,
      people: superAdmin
        ? {
            total: staff.length,
            enabled: staff.filter((row) => row.enabled).length,
            bars: [
              { name: "可查询", count: staff.filter((row) => row.enabled && row.canQuery).length },
              { name: "可入库", count: staff.filter((row) => row.enabled && row.canInbound).length },
              { name: "可出库", count: staff.filter((row) => row.enabled && row.canOutbound).length },
              { name: "已停用", count: staff.filter((row) => !row.enabled).length },
            ],
          }
        : null,
      feed: recentDocs.map((doc) => ({
        id: doc.id,
        docNo: doc.docNo,
        type: doc.type,
        source: doc.source,
        note: doc.note,
        createdAt: doc.createdAt.toISOString(),
        createdBy: doc.createdBy?.displayName ?? "系统",
        qty: round2(doc.lines.reduce((sum, line) => sum + num(line.qty), 0)),
        lines: doc.lines.map((line) => ({
          itemId: line.item.id,
          sku: line.item.sku,
          name: line.item.name,
          qty: num(line.qty),
        })),
      })),
    };
  }

  /**
   * 返回最近 50 张库存单据。
   * @returns 单据及明细
   */
  async documents() {
    const rows = await this.prisma.stockDocument.findMany({
      orderBy: { createdAt: "desc" },
      take: 50,
      include: { lines: { include: { item: true } }, createdBy: true },
    });
    return rows.map((row) => ({
      id: row.id,
      docNo: row.docNo,
      type: row.type,
      source: row.source,
      note: row.note,
      createdAt: row.createdAt.toISOString(),
      createdBy: row.createdBy?.displayName ?? null,
      lines: row.lines.map((line) => ({ sku: line.item.sku, name: line.item.name, qty: num(line.qty) })),
    }));
  }

  /**
   * 返回最近 50 条库存流水，可按 SKU 过滤。
   * @param sku 物料编码，为空时返回全部
   * @returns 流水列表
   */
  async transactions(sku?: string) {
    const item = sku ? await this.prisma.item.findUnique({ where: { sku } }) : null;
    if (sku && !item) throw new NotFoundException(`物料不存在：${sku}`);
    const rows = await this.prisma.inventoryTransaction.findMany({
      where: item ? { itemId: item.id } : undefined,
      orderBy: { createdAt: "desc" },
      take: 50,
      include: { item: true, document: true },
    });
    return rows.map((row) => ({
      id: row.id,
      sku: row.item.sku,
      name: row.item.name,
      docNo: row.document.docNo,
      type: row.document.type,
      source: row.document.source,
      qtyDelta: num(row.qtyDelta),
      onHandAfter: num(row.onHandAfter),
      createdAt: row.createdAt.toISOString(),
      note: row.document.note,
    }));
  }

  /**
   * 在同一事务里过账单据并改写结存。结存行先加锁，出库不得超过可用量，调整后现存不能为负。
   * 入库增加现存，出库减少现存，调整按带符号数量增减。
   * @param input 单据类型、来源、明细和操作人
   * @returns 已过账的单据
   */
  async createDocument(input: CreateDocumentInput) {
    if (!input.lines.length) throw new BadRequestException("至少需要一行明细");
    const warehouse = await this.prisma.warehouse.findUnique({
      where: { code: input.warehouseCode ?? "WH-MAIN" },
    });
    if (!warehouse) throw new NotFoundException("仓库不存在");
    const prefix = input.type === "inbound" ? "IN" : input.type === "outbound" ? "OUT" : "ADJ";

    return this.prisma.$transaction(async (tx) => {
      const resolved = [];
      for (const line of input.lines) {
        if (!Number.isFinite(line.qty) || line.qty === 0) throw new BadRequestException("数量必须是非 0 数字");
        if (input.type !== "adjust" && line.qty <= 0) throw new BadRequestException("入库和出库数量必须大于 0");
        const item = await tx.item.findUnique({ where: { sku: line.sku } });
        if (!item) throw new NotFoundException(`物料不存在：${line.sku}`);
        resolved.push({ item, qty: line.qty });
      }

      const document = await tx.stockDocument.create({
        data: {
          docNo: `${prefix}-${Date.now()}`,
          type: input.type,
          source: input.source,
          warehouseId: warehouse.id,
          note: input.note,
          createdById: input.userId,
          conversationId: input.conversationId,
          lines: { create: resolved.map((line) => ({ itemId: line.item.id, qty: line.qty })) },
        },
      });

      const posted = [];
      for (const line of resolved) {
        const balance = await tx.inventoryBalance.upsert({
          where: { warehouseId_itemId: { warehouseId: warehouse.id, itemId: line.item.id } },
          create: { warehouseId: warehouse.id, itemId: line.item.id },
          update: {},
        });
        const onHand = num(balance.onHand);
        const available = onHand - num(balance.allocated);
        const delta = input.type === "outbound" ? -line.qty : line.qty;
        if (input.type === "outbound" && line.qty > available + 1e-9) {
          throw new BadRequestException(`${line.item.sku} 可用库存不足，现有 ${available}，请求出库 ${line.qty}`);
        }
        const next = onHand + delta;
        if (next < -1e-9) throw new BadRequestException(`${line.item.sku} 调整后库存不能为负`);
        await tx.inventoryBalance.update({
          where: { warehouseId_itemId: { warehouseId: warehouse.id, itemId: line.item.id } },
          data: { onHand: next },
        });
        await tx.inventoryTransaction.create({
          data: {
            documentId: document.id,
            itemId: line.item.id,
            warehouseId: warehouse.id,
            qtyDelta: delta,
            onHandAfter: next,
          },
        });
        posted.push({ sku: line.item.sku, name: line.item.name, qtyDelta: delta, onHandAfter: next });
      }

      return {
        id: document.id,
        docNo: document.docNo,
        type: document.type,
        source: document.source,
        note: input.note ?? null,
        createdAt: new Date().toISOString(),
        lines: posted,
      };
    });
  }

  /**
   * 从在售物料里随机挑几条，各开一张入库或出库单。出库不超过可用量，没有可用量时改为入库。
   * @returns 成功过账的单据数
   */
  async simulateMovements() {
    const items = (await this.items.list()).filter((item) => item.status === "active");
    if (!items.length) return 0;
    const count = 1 + Math.floor(Math.random() * Math.min(4, items.length));
    const picked = [...items].sort(() => Math.random() - 0.5).slice(0, count);
    let posted = 0;
    for (const item of picked) {
      const canShip = Math.floor(item.available);
      const inbound = Math.random() < 0.5 || canShip < 1;
      const qty = inbound ? 1 + Math.floor(Math.random() * 12) : 1 + Math.floor(Math.random() * Math.min(12, canShip));
      if (qty <= 0) continue;
      try {
        const document = await this.createDocument({
          type: inbound ? "inbound" : "outbound",
          source: "simulate",
          note: "模拟出入库",
          lines: [{ sku: item.sku, qty }],
        });
        posted += 1;
        this.logger.log(`${document.docNo} ${item.sku} ${inbound ? "入库" : "出库"} ${qty}`);
      } catch (error) {
        const message = error instanceof Error ? error.message : "模拟出入库失败";
        this.logger.warn(`${item.sku} 模拟失败：${message}`);
      }
    }
    return posted;
  }

  /**
   * 读取是否启用每小时模拟出入库。
   * @returns SIMULATE_STOCK 为 true、1、yes 或 on 时启用
   */
  private simulationEnabled() {
    const raw = this.config.get<string>("SIMULATE_STOCK") ?? "";
    return ["1", "true", "yes", "on"].includes(raw.trim().toLowerCase());
  }
}

/**
 * 取上海时区的日期键。
 * @param date 时间点
 * @returns YYYY-MM-DD
 */
function shanghaiDay(date: Date) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "Asia/Shanghai",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  const read = (type: string) => parts.find((part) => part.type === type)?.value ?? "";
  return `${read("year")}-${read("month")}-${read("day")}`;
}

/**
 * 在日期键上加减天数。
 * @param day YYYY-MM-DD
 * @param delta 天数，可为负
 * @returns 新的日期键
 */
function addDays(day: string, delta: number) {
  const [year, month, date] = day.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, date + delta)).toISOString().slice(0, 10);
}

/**
 * 上海时区某日的零点。
 * @param day YYYY-MM-DD
 * @returns 对应的 UTC 时间
 */
function shanghaiStart(day: string) {
  const [year, month, date] = day.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, date, -8, 0, 0));
}

/**
 * 把金额和数量收成两位小数。
 * @param value 原始数值
 * @returns 两位小数
 */
function round2(value: number) {
  return Math.round(value * 100) / 100;
}
