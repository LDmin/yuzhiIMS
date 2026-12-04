import { BadRequestException, Injectable, NotFoundException } from "@nestjs/common";
import { num } from "../common/numbers";
import { PrismaService } from "../prisma/prisma.module";
import { postStockDocument } from "./inventory-posting";
import { nextDocNo } from "./numbering";

export interface TransferLineInput {
  sku: string;
  qty: number;
}

/**
 * 仓间调拨：同一事务里出库再入库，两仓现存之和不变。
 */
@Injectable()
export class TransfersService {
  /**
   * 注入数据库客户端。
   * @param prisma 数据库客户端
   */
  constructor(private readonly prisma: PrismaService) {}

  /**
   * 列出调拨单。
   * @returns 调拨列表
   */
  async list() {
    const rows = await this.prisma.transferOrder.findMany({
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
   * 过账一张调拨单。
   * @param fromCode 调出仓
   * @param toCode 调入仓
   * @param lines 明细
   * @param note 备注
   * @param userId 操作人
   * @returns 调拨单和两张库存单据
   */
  async create(
    fromCode: string,
    toCode: string,
    lines: TransferLineInput[],
    note?: string,
    userId?: string,
  ) {
    if (fromCode === toCode) throw new BadRequestException("调出仓和调入仓不能相同");
    if (!lines.length) throw new BadRequestException("至少需要一行明细");
    const from = await this.prisma.warehouse.findUnique({ where: { code: fromCode } });
    const to = await this.prisma.warehouse.findUnique({ where: { code: toCode } });
    if (!from || !to) throw new NotFoundException("仓库不存在");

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
                const item = await tx.item.findUnique({ where: { sku: line.sku } });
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
        lines: transfer.lines.map((line) => ({
          itemId: line.itemId,
          qty: num(line.qty),
          unitCost: num(line.item.unitCost),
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
        lines: transfer.lines.map((line) => ({
          itemId: line.itemId,
          qty: num(line.qty),
          unitCost: num(line.item.unitCost),
        })),
      });

      return {
        id: transfer.id,
        docNo: transfer.docNo,
        outbound,
        inbound,
      };
    });
  }
}
