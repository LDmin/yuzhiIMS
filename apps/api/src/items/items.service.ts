import { BadRequestException, Injectable, NotFoundException } from "@nestjs/common";
import { AbcClass, ForecastMethod, ItemStatus, MetadataFieldType, Prisma } from "../generated/prisma/client";
import { FORECAST_METHOD_LABEL } from "@yuzhi/shared";
import { assertTenantCompany, requireCompanyId, type TenantScope } from "../company/tenant";
import { day, num, numOrNull } from "../common/numbers";
import { replenishmentGap } from "../erp/money";
import { PrismaService } from "../prisma/prisma.module";
import { removeUpload, saveDataUrl } from "./uploads";

const itemInclude = {
  policy: true,
  balances: { include: { warehouse: { select: { companyId: true } } } },
  groups: { include: { group: true } },
  suppliers: { include: { supplier: true } },
  images: { orderBy: { sortOrder: "asc" as const } },
  snapshots: { orderBy: { createdAt: "desc" as const }, take: 1 },
} satisfies Prisma.ItemInclude;

type ItemRecord = Prisma.ItemGetPayload<{ include: typeof itemInclude }>;

export type ItemListQuery = {
  q?: string;
  status?: "active" | "discontinued";
  category?: string[];
  categoryOp?: "is" | "isNot";
  stock?: "ok" | "low" | "zero";
  sort?: string;
  dir?: "asc" | "desc";
  page?: number;
  pageSize?: number;
};

export type ItemListResult = {
  items: ReturnType<ItemsService["card"]>[];
  total: number;
  counts: { all: number; active: number; discontinued: number };
};

const UNCATEGORIZED = "none";

@Injectable()
export class ItemsService {
  /**
   * 注入数据库客户端。
   * @param prisma 数据库客户端
   */
  constructor(private readonly prisma: PrismaService) {}

  /**
   * 按关键字列出物料卡片（内部/工具用，不分页）。
   * @param query 关键字，为空时返回全部
   * @param scope 租户范围
   * @returns 物料卡片列表
   */
  async list(query?: string, scope?: TenantScope) {
    const result = await this.search({ q: query }, scope);
    return result.items;
  }

  /**
   * 按关键字、状态、分类、库存与排序筛选物料，支持分页。
   * 库存类条件（不足/充足/零库存）依赖结存与计划快照，在卡片层过滤。
   * @param query 列表筛选
   * @param scope 租户范围
   * @returns 当前页卡片、命中总数与各状态计数（计数不含 status，含其余筛选）
   */
  async search(query: ItemListQuery = {}, scope?: TenantScope): Promise<ItemListResult> {
    const companyId = requireCompanyId(scope);
    const q = query.q?.trim() || undefined;
    const category = (query.category ?? []).map((part) => part.trim()).filter(Boolean);
    const categoryOp = query.categoryOp === "isNot" ? "isNot" : "is";
    const stock = query.stock === "ok" || query.stock === "low" || query.stock === "zero" ? query.stock : undefined;
    const status = query.status === "active" || query.status === "discontinued" ? query.status : undefined;
    const sort = query.sort?.trim() || "sku";
    const dir = query.dir === "desc" ? "desc" : "asc";
    const paginate = query.page != null || query.pageSize != null;
    const pageSize = paginate ? Math.min(200, Math.max(1, Math.floor(query.pageSize ?? 50))) : Number.MAX_SAFE_INTEGER;
    const page = paginate ? Math.max(1, Math.floor(query.page ?? 1)) : 1;

    const items = await this.prisma.item.findMany({
      where: {
        companyId,
        ...(q
          ? {
              OR: [
                { sku: { contains: q } },
                { name: { contains: q } },
                { groups: { some: { group: { name: { contains: q } } } } },
                { metadata: { some: { value: { contains: q } } } },
              ],
            }
          : {}),
        ...categoryWhere(category, categoryOp),
      },
      include: itemInclude,
      orderBy: { sku: "asc" },
    });

    let cards = items.map((item) => this.card(item, companyId));
    if (stock === "low") cards = cards.filter((row) => row.belowReorder);
    else if (stock === "ok") cards = cards.filter((row) => row.snapshot != null && !row.belowReorder);
    else if (stock === "zero") cards = cards.filter((row) => row.onHand === 0);

    const counts = {
      all: cards.length,
      active: cards.filter((row) => row.status === "active").length,
      discontinued: cards.filter((row) => row.status === "discontinued").length,
    };

    if (status) cards = cards.filter((row) => row.status === status);

    const factor = dir === "asc" ? 1 : -1;
    cards = [...cards].sort((a, b) => {
      if (sort === "sku") return a.sku.localeCompare(b.sku, undefined, { sensitivity: "base" }) * factor;
      const av = sortMetric(a, sort);
      const bv = sortMetric(b, sort);
      if (av == null && bv == null) return a.sku.localeCompare(b.sku);
      if (av == null) return 1;
      if (bv == null) return -1;
      if (av === bv) return a.sku.localeCompare(b.sku);
      return av < bv ? -factor : factor;
    });

    const total = cards.length;
    const start = (page - 1) * pageSize;
    return { items: cards.slice(start, start + pageSize), total, counts };
  }

  /**
   * 读取物料详情，包含需求、预测点和最近 20 条流水。
   * @param id 物料主键
   * @param scope 租户范围
   * @returns 物料卡片及历史明细
   */
  async get(id: string, scope?: TenantScope) {
    const item = await this.prisma.item.findUnique({ where: { id }, include: itemInclude });
    if (!item) throw new NotFoundException("物料不存在");
    assertTenantCompany(scope, item.companyId);
    const [run, demands, transactions] = await Promise.all([
      item.snapshots[0]
        ? this.prisma.forecastRun.findUnique({
            where: { id: item.snapshots[0].runId },
            include: { points: { orderBy: { periodStart: "asc" } } },
          })
        : Promise.resolve(null),
      this.prisma.demandPeriod.findMany({ where: { itemId: id }, orderBy: { periodStart: "asc" } }),
      this.prisma.inventoryTransaction.findMany({
        where: { itemId: id },
        orderBy: { createdAt: "desc" },
        take: 20,
        include: { document: true },
      }),
    ]);
    const [openPurchase, openSales, locationBalances] = await Promise.all([
      this.prisma.purchaseOrderLine.findMany({
        where: {
          itemId: id,
          order: { status: { in: ["confirmed", "partial"] } },
        },
      }),
      this.prisma.salesOrderLine.findMany({
        where: {
          itemId: id,
          order: { status: { in: ["confirmed", "partial"] } },
        },
      }),
      this.prisma.inventoryLocationBalance.findMany({
        where: { itemId: id, onHand: { not: 0 }, warehouse: { companyId: item.companyId } },
        include: { location: true, warehouse: true },
        orderBy: [{ warehouse: { code: "asc" } }, { location: { code: "asc" } }],
      }),
    ]);
    const openPurchaseQty = openPurchase.reduce((sum, line) => sum + Math.max(0, num(line.qty) - num(line.receivedQty)), 0);
    const openSalesQty = openSales.reduce((sum, line) => sum + Math.max(0, num(line.qty) - num(line.shippedQty)), 0);

    return {
      ...this.card(item, item.companyId),
      openPurchaseQty,
      openSalesQty,
      locationBalances: locationBalances.map((row) => ({
        warehouseCode: row.warehouse.code,
        warehouseName: row.warehouse.name,
        locationId: row.locationId,
        locationCode: row.location.code,
        onHand: num(row.onHand),
      })),
      demands: demands.map((row) => ({
        periodStart: day(row.periodStart),
        actualDemand: num(row.actualDemand),
        salesQty: num(row.salesQty),
        stockoutFlag: row.stockoutFlag,
        oneTimeFlag: row.oneTimeFlag,
        returnQty: num(row.returnQty),
      })),
      forecast: (run?.points ?? []).map((row) => ({
        periodStart: day(row.periodStart),
        isFuture: row.isFuture,
        actualD: numOrNull(row.actualD),
        n: numOrNull(row.n),
        b: numOrNull(row.b),
        g: numOrNull(row.g),
        t: numOrNull(row.t),
        a: numOrNull(row.a),
        s: num(row.s),
        e: num(row.e),
        f: numOrNull(row.f),
        errorPct: numOrNull(row.errorPct),
      })),
      transactions: transactions.map((row) => ({
        id: row.id,
        docNo: row.document.docNo,
        type: row.document.type,
        source: row.document.source,
        qtyDelta: num(row.qtyDelta),
        onHandAfter: num(row.onHandAfter),
        createdAt: row.createdAt.toISOString(),
      })),
      metadata: await this.metadataForItem(id),
    };
  }

  /**
   * 保存物料的自定义元数据。只接受已启用的物料字段，空值会清掉原记录。
   * @param id 物料主键
   * @param values 以字段编码为键的值
   * @param scope 租户范围
   * @returns 更新后的物料详情
   */
  async updateMetadata(id: string, values: Record<string, unknown>, scope?: TenantScope) {
    const item = await this.requireItem(id, scope);
    const fields = await this.prisma.metadataField.findMany({
      where: { target: "item", enabled: true },
      orderBy: [{ sortOrder: "asc" }, { code: "asc" }],
    });
    const byCode = new Map(fields.map((field) => [field.code, field]));
    for (const code of Object.keys(values)) {
      if (!byCode.has(code)) throw new BadRequestException(`未知字段 ${code}`);
    }
    const writes = fields
      .filter((field) => Object.prototype.hasOwnProperty.call(values, field.code))
      .map((field) => {
        const stored = this.normalizeMetadata(field, values[field.code]);
        if (field.required && stored == null) throw new BadRequestException(`${field.label}不能为空`);
        return { field, stored };
      });
    await this.prisma.$transaction(
      writes.map(({ field, stored }) =>
        stored == null
          ? this.prisma.metadataValue.deleteMany({ where: { fieldId: field.id, itemId: id } })
          : this.prisma.metadataValue.upsert({
              where: { fieldId_itemId: { fieldId: field.id, itemId: id } },
              create: { fieldId: field.id, itemId: id, value: stored },
              update: { value: stored },
            }),
      ),
    );
    return this.get(id, scope);
  }

  /**
   * 新建物料，并按 ABC 分类写入默认计划策略；可选绑定商品分类。
   * @param input SKU、名称、ABC、单位成本、计量单位和商品分类
   * @param scope 租户范围
   * @returns 新建后的物料卡片
   */
  async create(
    input: {
      sku: string;
      name: string;
      abcClass: AbcClass;
      unitCost: number;
      uom?: string;
      categoryGroupId?: string;
    },
    scope?: TenantScope,
  ) {
    const companyId = requireCompanyId(scope);
    const sku = input.sku.trim();
    const exists = await this.prisma.item.findUnique({
      where: { companyId_sku: { companyId, sku } },
    });
    if (exists) throw new BadRequestException("SKU 已存在");
    const categoryId = input.categoryGroupId?.trim() || "";
    if (categoryId) await this.requireSeasonalGroup(categoryId, companyId);
    const forecastConfig = await this.prisma.itemGroup.findFirst({
      where: { companyId, type: "forecast_config" },
      orderBy: { code: "asc" },
    });
    const groupIds = [...(categoryId ? [categoryId] : []), ...(forecastConfig ? [forecastConfig.id] : [])];
    const serviceLevel = input.abcClass === "A" ? 0.99 : input.abcClass === "B" ? 0.95 : 0.9;
    const item = await this.prisma.item.create({
      data: {
        companyId,
        sku,
        name: input.name.trim(),
        abcClass: input.abcClass,
        unitCost: input.unitCost,
        uom: input.uom?.trim() || "件",
        status: ItemStatus.active,
        policy: {
          create: {
            serviceLevel,
            orderCycleDays: 28,
            leadTimeDays: 7,
            forecastInterval: "week",
            forecastMethod: "eight_step",
            alpha: 0.3,
            beta: 0.4,
            movingWindow: 3,
            orderCost: 50,
            carryingCostRate: 0.2,
          },
        },
        groups: groupIds.length ? { create: groupIds.map((groupId) => ({ groupId })) } : undefined,
      },
      include: itemInclude,
    });
    return this.card(item, companyId);
  }

  /**
   * 设置物料商品分类：替换现有 seasonal 分组，保留其它类型分组。
   * @param id 物料主键
   * @param categoryGroupId seasonal 分组主键；null 表示清空
   * @param scope 租户范围
   */
  async updateCategory(id: string, categoryGroupId: string | null, scope?: TenantScope) {
    const item = await this.requireItem(id, scope);
    const nextId = categoryGroupId?.trim() || "";
    if (nextId) await this.requireSeasonalGroup(nextId, item.companyId);
    const current = await this.prisma.itemGroupMember.findMany({
      where: { itemId: id },
      include: { group: true },
    });
    const removeIds = current.filter((row) => row.group.type === "seasonal").map((row) => row.groupId);
    await this.prisma.$transaction(async (tx) => {
      if (removeIds.length) {
        await tx.itemGroupMember.deleteMany({
          where: { itemId: id, groupId: { in: removeIds } },
        });
      }
      if (nextId) {
        await tx.itemGroupMember.create({ data: { itemId: id, groupId: nextId } });
      }
    });
    return this.get(id, scope);
  }

  private async requireSeasonalGroup(id: string, companyId: string) {
    const group = await this.prisma.itemGroup.findUnique({ where: { id } });
    if (!group) throw new NotFoundException("分类不存在");
    if (group.companyId !== companyId) throw new BadRequestException("分类不属于当前公司");
    if (group.type !== "seasonal") throw new BadRequestException("只能绑定商品分类（seasonal）");
    return group;
  }

  private async requireItem(id: string, scope?: TenantScope) {
    const item = await this.prisma.item.findUnique({ where: { id } });
    if (!item) throw new NotFoundException("物料不存在");
    assertTenantCompany(scope, item.companyId);
    return item;
  }

  /**
   * 更新物料的计划策略。只覆盖传入的字段。
   * @param id 物料主键
   * @param input 要修改的策略字段
   * @param scope 租户范围
   * @returns 更新后的物料详情
   */
  async updatePolicy(
    id: string,
    input: {
      serviceLevel?: number;
      orderCycleDays?: number;
      leadTimeDays?: number;
      forecastInterval?: "week" | "month";
      forecastMethod?: ForecastMethod;
      alpha?: number;
      beta?: number;
      movingWindow?: number;
      orderCost?: number;
      carryingCostRate?: number;
      annualDemandOverride?: number | null;
    },
    scope?: TenantScope,
  ) {
    await this.requireItem(id, scope);
    const item = await this.prisma.item.findUnique({ where: { id }, include: { policy: true } });
    if (!item?.policy) throw new NotFoundException("物料或计划策略不存在");
    await this.prisma.planningPolicy.update({
      where: { itemId: id },
      data: {
        serviceLevel: input.serviceLevel,
        orderCycleDays: input.orderCycleDays,
        leadTimeDays: input.leadTimeDays,
        forecastInterval: input.forecastInterval,
        forecastMethod: input.forecastMethod,
        alpha: input.alpha,
        beta: input.beta,
        movingWindow: input.movingWindow,
        orderCost: input.orderCost,
        carryingCostRate: input.carryingCostRate,
        annualDemandOverride: input.annualDemandOverride === undefined ? undefined : input.annualDemandOverride,
      },
    });
    return this.get(id, scope);
  }

  /**
   * 给物料追加一张图片，按现有顺序排在最后。
   * @param id 物料主键
   * @param dataUrl 图片的 data URL
   * @param scope 租户范围
   * @returns 更新后的物料详情
   */
  async addImage(id: string, dataUrl: string, scope?: TenantScope) {
    await this.requireItem(id, scope);
    const item = await this.prisma.item.findUnique({ where: { id }, include: { images: true } });
    if (!item) throw new NotFoundException("物料不存在");
    const url = saveDataUrl(dataUrl);
    const sortOrder = item.images.reduce((max, image) => Math.max(max, image.sortOrder), 0) + 1;
    await this.prisma.itemImage.create({ data: { itemId: id, url, sortOrder } });
    return this.get(id, scope);
  }

  /**
   * 删除物料的一张图片和对应文件。
   * @param id 物料主键
   * @param imageId 图片主键
   * @param scope 租户范围
   * @returns 更新后的物料详情
   */
  async removeImage(id: string, imageId: string, scope?: TenantScope) {
    await this.requireItem(id, scope);
    const image = await this.prisma.itemImage.findFirst({ where: { id: imageId, itemId: id } });
    if (!image) throw new NotFoundException("图片不存在");
    await this.prisma.itemImage.delete({ where: { id: imageId } });
    removeUpload(image.url);
    return this.get(id, scope);
  }

  /**
   * 读取已启用的物料元数据，并带上这条物料已保存的值。
   * @param itemId 物料主键
   * @returns 字段定义和当前值
   */
  private async metadataForItem(itemId: string) {
    const [fields, values] = await Promise.all([
      this.prisma.metadataField.findMany({
        where: { target: "item", enabled: true },
        orderBy: [{ sortOrder: "asc" }, { code: "asc" }],
      }),
      this.prisma.metadataValue.findMany({ where: { itemId } }),
    ]);
    const stored = new Map(values.map((row) => [row.fieldId, row.value]));
    return fields.map((field) => ({
      code: field.code,
      label: field.label,
      fieldType: field.fieldType,
      required: field.required,
      options: this.readOptions(field.options),
      description: field.description,
      value: stored.get(field.id) ?? null,
    }));
  }

  /**
   * 按字段类型把提交值收成可存储的文本。空值返回 null。
   * @param field 字段定义
   * @param raw 提交值
   * @returns 存库文本；清空时为 null
   */
  private normalizeMetadata(
    field: { label: string; fieldType: MetadataFieldType; options: Prisma.JsonValue | null },
    raw: unknown,
  ) {
    if (raw == null || raw === "") return null;
    if (field.fieldType === "text") {
      if (typeof raw !== "string") throw new BadRequestException(`${field.label}需要文本`);
      const text = raw.trim();
      return text || null;
    }
    if (field.fieldType === "number") {
      const value = typeof raw === "number" ? raw : Number(raw);
      if (!Number.isFinite(value)) throw new BadRequestException(`${field.label}需要数字`);
      return String(value);
    }
    if (field.fieldType === "date") {
      if (typeof raw !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(raw) || Number.isNaN(Date.parse(raw))) {
        throw new BadRequestException(`${field.label}需要 YYYY-MM-DD 日期`);
      }
      return raw;
    }
    if (field.fieldType === "boolean") {
      if (typeof raw !== "boolean") throw new BadRequestException(`${field.label}需要是或否`);
      return raw ? "true" : "false";
    }
    if (typeof raw !== "string" || !this.readOptions(field.options).includes(raw)) {
      throw new BadRequestException(`${field.label}不在可选项中`);
    }
    return raw;
  }

  /**
   * 把下拉选项 JSON 还原成字符串数组。
   * @param value 选项 JSON
   * @returns 选项文本
   */
  private readOptions(value: Prisma.JsonValue | null) {
    if (!Array.isArray(value)) return [];
    return value.filter((item): item is string => typeof item === "string");
  }

  /**
   * 把物料、结存和最近快照收成前端使用的卡片。
   * 可用量 = 现存 − 已分配；现存加在途不高于再订货点时标记为需要补货。
   * 结存只取本公司仓库。
   * @param item 带策略、结存和快照的物料
   * @param companyId 本公司
   * @returns 物料卡片
   */
  card(item: ItemRecord, companyId?: string) {
    const balance = (companyId
      ? item.balances.filter((row) => row.warehouse.companyId === companyId)
      : item.balances)[0];
    const snapshot = item.snapshots[0];
    const onHand = num(balance?.onHand);
    const allocated = num(balance?.allocated);
    const inTransit = num(balance?.inTransit);
    const reorderPoint = snapshot ? num(snapshot.reorderPoint) : null;
    const eoq = snapshot ? num(snapshot.eoq) : null;
    const gapRaw = reorderPoint != null ? replenishmentGap(reorderPoint, onHand, inTransit, allocated) : null;
    const gap = gapRaw != null ? Math.max(0, gapRaw) : null;
    const suggestedQty =
      gap != null && eoq != null ? (gap > 0 ? Math.ceil(Math.max(gap, eoq)) : 0) : null;
    return {
      id: item.id,
      sku: item.sku,
      name: item.name,
      abcClass: item.abcClass,
      unitCost: num(item.unitCost),
      listPrice: num(item.listPrice),
      uom: item.uom,
      status: item.status,
      onHand,
      allocated,
      inTransit,
      available: onHand - allocated,
      gap,
      suggestedQty,
      images: item.images.map((image) => ({ id: image.id, url: image.url })),
      groups: item.groups.map((row) => ({
        id: row.group.id,
        code: row.group.code,
        name: row.group.name,
        type: row.group.type,
      })),
      category: (() => {
        const seasonal = item.groups.find((row) => row.group.type === "seasonal")?.group;
        return seasonal ? { id: seasonal.id, code: seasonal.code, name: seasonal.name } : null;
      })(),
      supplier: item.suppliers[0]
        ? {
            code: item.suppliers[0].supplier.code,
            name: item.suppliers[0].supplier.name,
            leadTimeDays: item.suppliers[0].leadTimeDays,
            moq: num(item.suppliers[0].moq),
            price: num(item.suppliers[0].price),
          }
        : null,
      policy: item.policy
        ? {
            serviceLevel: num(item.policy.serviceLevel),
            orderCycleDays: item.policy.orderCycleDays,
            leadTimeDays: item.policy.leadTimeDays,
            forecastInterval: item.policy.forecastInterval,
            forecastMethod: item.policy.forecastMethod,
            forecastMethodLabel: FORECAST_METHOD_LABEL[item.policy.forecastMethod],
            alpha: num(item.policy.alpha),
            beta: num(item.policy.beta),
            movingWindow: item.policy.movingWindow,
            orderCost: num(item.policy.orderCost),
            carryingCostRate: num(item.policy.carryingCostRate),
            annualDemandOverride: numOrNull(item.policy.annualDemandOverride),
          }
        : null,
      snapshot: snapshot
        ? {
            sigma: num(snapshot.sigma),
            serviceLevel: num(snapshot.serviceLevel),
            asl: num(snapshot.asl),
            z: num(snapshot.z),
            safetyStock: num(snapshot.safetyStock),
            leadTimeDemand: num(snapshot.leadTimeDemand),
            reorderPoint: num(snapshot.reorderPoint),
            annualDemand: num(snapshot.annualDemand),
            orderCost: num(snapshot.orderCost),
            carryingCost: num(snapshot.carryingCost),
            eoq: num(snapshot.eoq),
            createdAt: snapshot.createdAt.toISOString(),
          }
        : null,
      belowReorder:
        reorderPoint != null &&
        replenishmentGap(reorderPoint, onHand, inTransit, allocated) >= -1e-9,
    };
  }
}

/**
 * 分类筛选：none 表示未分类；is / isNot 对应包含或不包含所选分类。
 */
function categoryWhere(category: string[], op: "is" | "isNot"): Prisma.ItemWhereInput {
  if (!category.length) return {};
  const ids = category.filter((id) => id !== UNCATEGORIZED);
  const includeNone = category.includes(UNCATEGORIZED);
  const clauses: Prisma.ItemWhereInput[] = [];
  if (ids.length) {
    clauses.push({ groups: { some: { groupId: { in: ids }, group: { type: "seasonal" } } } });
  }
  if (includeNone) {
    clauses.push({ NOT: { groups: { some: { group: { type: "seasonal" } } } } });
  }
  if (!clauses.length) return {};
  const match = clauses.length === 1 ? clauses[0]! : { OR: clauses };
  return op === "is" ? match : { NOT: match };
}

/**
 * 列表可排序的数值字段。
 */
function sortMetric(
  row: {
    onHand: number;
    available: number;
    inTransit: number;
    gap: number | null;
    suggestedQty: number | null;
    snapshot: { reorderPoint: number } | null;
  },
  key: string,
): number | null {
  if (key === "onHand") return row.onHand;
  if (key === "available") return row.available;
  if (key === "inTransit") return row.inTransit;
  if (key === "reorderPoint") return row.snapshot?.reorderPoint ?? null;
  if (key === "gap") return row.gap;
  if (key === "suggestedQty") return row.suggestedQty;
  return null;
}
