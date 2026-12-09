import { BadRequestException, Injectable, NotFoundException } from "@nestjs/common";
import { assertTenantWarehouse, requireCompanyId, type TenantScope } from "../company/tenant";
import { num } from "../common/numbers";
import { PrismaService } from "../prisma/prisma.module";
import { AuditService } from "./audit.service";
import { postStockDocument } from "./inventory-posting";
import { nextDocNo } from "./numbering";

export interface TransferLineInput {
  sku: string;
  qty: number;
  fromLocationId?: string;
  toLocationId?: string;
  fromLocationCode?: string;
  toLocationCode?: string;
}

/**
 * 仓间调拨：同一事务里出库再入库，两仓现存之和不变。
 */
@Injectable()
export class TransfersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  /**
   * 列出调拨单。
   * @param scope 租户范围
   */
  async list(scope?: TenantScope) {
    const companyId = requireCompanyId(scope);
    const rows = await this.prisma.transferOrder.findMany({
      where: { fromWarehouse: { companyId } },
      orderBy: { createdAt: "desc" },
      include: {
        fromWarehouse: true,
        toWarehouse: true,
        lines: { include: { item: true } },
      },
    });
    return rows.map((row) => ({
      id: row.id,
      docNo: row.docNo,
      status: row.status,
      note: row.note,
      createdAt: row.createdAt.toISOString(),
      fromWarehouse: { code: row.fromWarehouse.code, name: row.fromWarehouse.name },
      toWarehouse: { code: row.toWarehouse.code, name: row.toWarehouse.name },
      lines: row.lines.map((line) => ({
        sku: line.item.sku,
        name: line.item.name,
        qty: num(line.qty),
      })),
    }));
  }

  /**
   * 过账一张调拨单；缺省库位时用各仓 DEFAULT。
   */
  async create(
    fromCode: string,
    toCode: string,
    lines: TransferLineInput[],
    note?: string,
    userId?: string,
    scope?: TenantScope,
  ) {
    if (fromCode === toCode) throw new BadRequestException("调出仓和调入仓不能相同");
    if (!lines.length) throw new BadRequestException("至少需要一行明细");
    const companyId = requireCompanyId(scope);
    const from = await this.prisma.warehouse.findUnique({
      where: { companyId_code: { companyId, code: fromCode } },
    });
    const to = await this.prisma.warehouse.findUnique({
      where: { companyId_code: { companyId, code: toCode } },
    });
    if (!from || !to) throw new NotFoundException("仓库不存在");
    assertTenantWarehouse(scope, from);
    assertTenantWarehouse(scope, to);

    return this.prisma.$transaction(async (tx) => {
      const transfer = await tx.transferOrder.create({
        data: {
          docNo: await nextDocNo(tx, "TF"),
          fromWarehouseId: from.id,
          toWarehouseId: to.id,
          note,
          lines: {
            create: await Promise.all(
              lines.map(async (line) => {
                const item = await tx.item.findUnique({
                  where: { companyId_sku: { companyId, sku: line.sku } },
                });
                if (!item) throw new NotFoundException(`物料不存在：${line.sku}`);
                if (!Number.isFinite(line.qty) || line.qty <= 0) throw new BadRequestException("数量必须大于 0");
                return { itemId: item.id, qty: line.qty };
              }),
            ),
          },
        },
        include: { lines: { include: { item: true } } },
      });

      const outbound = await postStockDocument(tx, {
        type: "outbound",
        source: "manual",
        warehouseId: from.id,
        sourceType: "transfer",
        sourceId: transfer.id,
        note: `调拨出库 ${transfer.docNo}`,
        userId,
        lines: transfer.lines.map((line, index) => ({
          itemId: line.itemId,
          qty: num(line.qty),
          unitCost: num(line.item.unitCost),
          locationId: lines[index]?.fromLocationId,
          locationCode: lines[index]?.fromLocationCode,
        })),
      });

      const inbound = await postStockDocument(tx, {
        type: "inbound",
        source: "manual",
        warehouseId: to.id,
        sourceType: "transfer",
        sourceId: transfer.id,
        note: `调拨入库 ${transfer.docNo}`,
        userId,
        lines: transfer.lines.map((line, index) => ({
          itemId: line.itemId,
          qty: num(line.qty),
          unitCost: num(line.item.unitCost),
          locationId: lines[index]?.toLocationId,
          locationCode: lines[index]?.toLocationCode,
        })),
      });

      await this.audit.write(tx, {
        companyId,
        actorId: userId,
        action: "transfer.post",
        entityType: "transfer_order",
        entityId: transfer.id,
        after: { docNo: transfer.docNo, from: fromCode, to: toCode },
      });

      return {
        id: transfer.id,
        docNo: transfer.docNo,
        outbound,
        inbound,
      };
    });
  }

  /**
   * 同仓库位转移：先从源库位出、再入目标库位（仓级合计不变）。
   */
  async moveWithinWarehouse(input: {
    warehouseCode: string;
    fromLocationId: string;
    toLocationId: string;
    sku: string;
    qty: number;
    note?: string;
    userId?: string;
    scope?: TenantScope;
  }) {
    if (input.fromLocationId === input.toLocationId) {
      throw new BadRequestException("源库位和目标库位不能相同");
    }
    const companyId = requireCompanyId(input.scope);
    const warehouse = await this.prisma.warehouse.findUnique({
      where: { companyId_code: { companyId, code: input.warehouseCode } },
    });
    if (!warehouse) throw new NotFoundException("仓库不存在");
    assertTenantWarehouse(input.scope, warehouse);
    const item = await this.prisma.item.findUnique({
      where: { companyId_sku: { companyId, sku: input.sku } },
    });
    if (!item) throw new NotFoundException(`物料不存在：${input.sku}`);

    return this.prisma.$transaction(async (tx) => {
      const outbound = await postStockDocument(tx, {
        type: "outbound",
        source: "manual",
        warehouseId: warehouse.id,
        sourceType: "transfer",
        note: input.note ?? `库位转移出 ${input.sku}`,
        userId: input.userId,
        lines: [
          {
            itemId: item.id,
            qty: input.qty,
            unitCost: num(item.unitCost),
            locationId: input.fromLocationId,
          },
        ],
      });
      const inbound = await postStockDocument(tx, {
        type: "inbound",
        source: "manual",
        warehouseId: warehouse.id,
        sourceType: "transfer",
        note: input.note ?? `库位转移入 ${input.sku}`,
        userId: input.userId,
        lines: [
          {
            itemId: item.id,
            qty: input.qty,
            unitCost: num(item.unitCost),
            locationId: input.toLocationId,
          },
        ],
      });
      return { outbound, inbound };
    });
  }
}
