import { BadRequestException, Injectable, NotFoundException } from "@nestjs/common";
import { StockDocSource, StockDocType } from "../generated/prisma/client";
import { randomUUID } from "crypto";
import { num } from "../common/numbers";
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
export class InventoryService {
  /**
   * 注入数据库和物料服务。
   * @param prisma 数据库客户端
   * @param items 物料服务
   */
  constructor(
    private readonly prisma: PrismaService,
    private readonly items: ItemsService,
  ) {}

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
        await tx.$executeRaw`
          INSERT INTO inventory_balances (id, warehouse_id, item_id, on_hand, allocated, in_transit)
          VALUES (${randomUUID()}, ${warehouse.id}, ${line.item.id}, 0, 0, 0)
          ON DUPLICATE KEY UPDATE id = id
        `;
        const rows = await tx.$queryRaw<Array<{ on_hand: unknown; allocated: unknown }>>`
          SELECT on_hand, allocated FROM inventory_balances
          WHERE warehouse_id = ${warehouse.id} AND item_id = ${line.item.id}
          FOR UPDATE
        `;
        const onHand = num(rows[0]?.on_hand);
        const available = onHand - num(rows[0]?.allocated);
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
}
