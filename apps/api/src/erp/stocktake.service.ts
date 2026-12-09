import { BadRequestException, Injectable, NotFoundException } from "@nestjs/common";
import { Prisma } from "../generated/prisma/client";
import { num } from "../common/numbers";
import { PrismaService } from "../prisma/prisma.module";
import { assertTenantWarehouse, requireCompanyId, type TenantScope } from "../company/tenant";
import { AuditService } from "./audit.service";
import { ensureDefaultLocation } from "./balance";
import { postStockDocument } from "./inventory-posting";
import { nextDocNo } from "./numbering";

const OPEN_STATUSES = ["draft", "counting"] as const;

export interface CreateStocktakeInput {
  warehouseId: string;
  zoneId?: string;
  locationIds?: string[];
  note?: string;
  userId?: string;
  scope?: TenantScope;
}

type StocktakeRow = Prisma.StocktakeGetPayload<{
  include: {
    warehouse: true;
    lines: { include: { item: true; location: true } };
    postedDocument: true;
  };
}>;

/**
 * 盘点：按库位快照账面，录入实盘后用调整单过差异。
 */
@Injectable()
export class StocktakeService {
  /**
   * 注入数据库客户端。
   * @param prisma 数据库客户端
   */
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  /**
   * 列出最近的盘点单。
   * @param scope 租户范围
   * @returns 盘点列表
   */
  async list(scope?: TenantScope) {
    const companyId = requireCompanyId(scope);
    const rows = await this.prisma.stocktake.findMany({
      where: { warehouse: { companyId } },
      orderBy: { createdAt: "desc" },
      take: 50,
      include: {
        warehouse: true,
        lines: { include: { item: true, location: true } },
        postedDocument: true,
      },
    });
    return rows.map((row) => this.present(row));
  }

  /**
   * 读取一张盘点单。
   * @param id 盘点主键
   * @param scope 租户范围
   * @returns 盘点单
   */
  async get(id: string, scope?: TenantScope) {
    const row = await this.load(id);
    assertTenantWarehouse(scope, row.warehouse);
    return this.present(row);
  }

  /**
   * 按仓库（可限定分区或库位）快照账面并生成草稿。
   * @param input 仓库和可选范围
   * @returns 草稿盘点单
   */
  async create(input: CreateStocktakeInput) {
    return this.prisma.$transaction(async (tx) => {
      const warehouse = await tx.warehouse.findUnique({ where: { id: input.warehouseId } });
      if (!warehouse) throw new NotFoundException("仓库不存在");
      assertTenantWarehouse(input.scope, warehouse);
      const locationFilter: Prisma.WarehouseLocationWhereInput = { warehouseId: warehouse.id };
      if (input.zoneId) locationFilter.zoneId = input.zoneId;
      if (input.locationIds?.length) locationFilter.id = { in: input.locationIds };

      const located = await tx.inventoryLocationBalance.findMany({
        where: {
          warehouseId: warehouse.id,
          NOT: { onHand: 0 },
          location: locationFilter,
        },
      });
      let lines = located.map((row) => ({
        itemId: row.itemId,
        locationId: row.locationId,
        bookQty: num(row.onHand),
        varianceQty: 0,
      }));

      const narrowed = Boolean(input.zoneId || input.locationIds?.length);
      if (!lines.length && !narrowed) {
        const warehouseBalances = await tx.inventoryBalance.findMany({
          where: { warehouseId: warehouse.id, NOT: { onHand: 0 } },
        });
        const fallback = await ensureDefaultLocation(tx, warehouse.id);
        lines = warehouseBalances.map((row) => ({
          itemId: row.itemId,
          locationId: fallback.id,
          bookQty: num(row.onHand),
          varianceQty: 0,
        }));
      }
      if (!lines.length) throw new BadRequestException("没有可盘点的库存");

      const created = await tx.stocktake.create({
        data: {
          docNo: await nextDocNo(tx, "ST"),
          warehouseId: warehouse.id,
          status: "draft",
          note: input.note,
          createdById: input.userId,
          lines: { create: lines },
        },
        include: {
          warehouse: true,
          lines: { include: { item: true, location: true } },
          postedDocument: true,
        },
      });
      return this.present(created);
    });
  }

  /**
   * 录入实盘数量。首次录入后状态变为盘点中。
   * @param id 盘点主键
   * @param updates 行与实盘数量
   * @returns 更新后的盘点单
   */
  async updateLines(id: string, updates: Array<{ id: string; countedQty: number }>, scope?: TenantScope) {
    if (!updates.length) throw new BadRequestException("至少需要录入一行");
    return this.prisma.$transaction(async (tx) => {
      const row = await tx.stocktake.findUnique({ where: { id }, include: { warehouse: true, lines: true } });
      if (!row) throw new NotFoundException("盘点单不存在");
      assertTenantWarehouse(scope, row.warehouse);
      if (!OPEN_STATUSES.includes(row.status as (typeof OPEN_STATUSES)[number])) {
        throw new BadRequestException("已结束的盘点不能再录入");
      }
      const byId = new Map(row.lines.map((line) => [line.id, line]));
      for (const update of updates) {
        const line = byId.get(update.id);
        if (!line) throw new NotFoundException("盘点明细不存在");
        if (!Number.isFinite(update.countedQty) || update.countedQty < 0) {
          throw new BadRequestException("实盘数量不能为负");
        }
        const book = num(line.bookQty);
        await tx.stocktakeLine.update({
          where: { id: line.id },
          data: { countedQty: update.countedQty, varianceQty: update.countedQty - book },
        });
      }
      await tx.stocktake.update({ where: { id }, data: { status: "counting" } });
      const refreshed = await this.loadTx(tx, id);
      return this.present(refreshed);
    });
  }

  /**
   * 按实盘与账面的差异生成一张调整单。无差异则只标记已过账。
   * @param id 盘点主键
   * @param userId 操作人
   * @returns 盘点单
   */
  async post(id: string, userId?: string, scope?: TenantScope) {
    return this.prisma.$transaction(async (tx) => {
      const row = await this.loadTx(tx, id);
      assertTenantWarehouse(scope, row.warehouse);
      if (!OPEN_STATUSES.includes(row.status as (typeof OPEN_STATUSES)[number])) {
        throw new BadRequestException("只有草稿或盘点中的单据可以过账");
      }
      if (row.lines.some((line) => line.countedQty == null)) {
        throw new BadRequestException("还有未录入实盘的行");
      }
      const diffs = row.lines
        .map((line) => {
          const variance = num(line.countedQty) - num(line.bookQty);
          return { line, variance };
        })
        .filter((entry) => Math.abs(entry.variance) > 1e-9);

      let postedDocumentId: string | null = null;
      if (diffs.length) {
        const posted = await postStockDocument(tx, {
          type: "adjust",
          source: "manual",
          warehouseId: row.warehouseId,
          sourceType: "stocktake",
          sourceId: row.id,
          note: `盘点差异 ${row.docNo}`,
          userId,
          lines: diffs.map((entry) => ({
            itemId: entry.line.itemId,
            locationId: entry.line.locationId,
            qty: entry.variance,
          })),
        });
        postedDocumentId = posted.id;
      }

      await tx.stocktake.update({
        where: { id },
        data: {
          status: "posted",
          postedAt: new Date(),
          postedDocumentId,
          lines: {
            update: row.lines.map((line) => ({
              where: { id: line.id },
              data: { varianceQty: num(line.countedQty) - num(line.bookQty) },
            })),
          },
        },
      });
      await this.audit.write(tx, {
        companyId: row.warehouse.companyId,
        actorId: userId,
        action: "stocktake.post",
        entityType: "stocktake",
        entityId: id,
        after: { docNo: row.docNo, postedDocumentId, diffLines: diffs.length },
      });
      return this.present(await this.loadTx(tx, id));
    });
  }

  /**
   * 取消未过账的盘点。
   * @param id 盘点主键
   * @returns 盘点单
   */
  async cancel(id: string, scope?: TenantScope) {
    const row = await this.load(id);
    assertTenantWarehouse(scope, row.warehouse);
    if (!OPEN_STATUSES.includes(row.status as (typeof OPEN_STATUSES)[number])) {
      throw new BadRequestException("已结束的盘点不能取消");
    }
    await this.prisma.stocktake.update({ where: { id }, data: { status: "cancelled" } });
    return this.present(await this.load(id));
  }

  private async load(id: string) {
    const row = await this.prisma.stocktake.findUnique({
      where: { id },
      include: {
        warehouse: true,
        lines: { include: { item: true, location: true } },
        postedDocument: true,
      },
    });
    if (!row) throw new NotFoundException("盘点单不存在");
    return row;
  }

  private async loadTx(tx: Prisma.TransactionClient, id: string) {
    const row = await tx.stocktake.findUnique({
      where: { id },
      include: {
        warehouse: true,
        lines: { include: { item: true, location: true } },
        postedDocument: true,
      },
    });
    if (!row) throw new NotFoundException("盘点单不存在");
    return row;
  }

  private present(row: StocktakeRow) {
    return {
      id: row.id,
      docNo: row.docNo,
      status: row.status,
      note: row.note,
      createdAt: row.createdAt.toISOString(),
      postedAt: row.postedAt?.toISOString() ?? null,
      postedDocumentId: row.postedDocumentId,
      postedDocNo: row.postedDocument?.docNo ?? null,
      warehouse: { id: row.warehouse.id, code: row.warehouse.code, name: row.warehouse.name },
      lines: row.lines.map((line) => ({
        id: line.id,
        sku: line.item.sku,
        name: line.item.name,
        locationId: line.locationId,
        locationCode: line.location.code,
        bookQty: num(line.bookQty),
        countedQty: line.countedQty == null ? null : num(line.countedQty),
        varianceQty: num(line.varianceQty),
      })),
    };
  }
}
