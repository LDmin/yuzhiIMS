import { BadRequestException, Injectable, NotFoundException } from "@nestjs/common";
import { Prisma } from "../generated/prisma/client";
import { num } from "../common/numbers";
import { PrismaService } from "../prisma/prisma.module";
import { balanceQty, lockBalance } from "./balance";
import { postStockDocument } from "./inventory-posting";
import { LedgerService } from "./ledger.service";
import { money } from "./money";
import { nextDocNo } from "./numbering";

export interface SalesLineInput {
  sku: string;
  qty: number;
  price?: number;
  taxRate?: number;
}

export interface CreateSalesInput {
  customerCode: string;
  warehouseCode?: string;
  note?: string;
  lines: SalesLineInput[];
  userId?: string;
}

/**
 * 销售订单：确认占用库存，发货走出库并释放占用。
 */
@Injectable()
export class SalesService {
  /**
   * 注入数据库和总账。
   * @param prisma 数据库客户端
   * @param ledger 总账服务
   */
  constructor(
    private readonly prisma: PrismaService,
    private readonly ledger: LedgerService,
  ) {}

  /**
   * 列出销售订单。
   * @returns 订单列表
   */
  async list() {
    const rows = await this.prisma.salesOrder.findMany({
      orderBy: { createdAt: "desc" },
      include: { customer: true, warehouse: true, lines: { include: { item: true } } },
    });
    return rows.map((row) => this.present(row));
  }

  /**
   * 读取一张销售订单。
   * @param id 订单主键
   * @returns 订单
   */
  async get(id: string) {
    const row = await this.prisma.salesOrder.findUnique({
      where: { id },
      include: { customer: true, warehouse: true, lines: { include: { item: true } } },
    });
    if (!row) throw new NotFoundException("销售订单不存在");
    return this.present(row);
  }

  /**
   * 新建草稿销售订单。行上默认带出物料销售价。
   * @param input 客户、仓库和明细
   * @returns 草稿订单
   */
  async create(input: CreateSalesInput) {
    if (!input.lines.length) throw new BadRequestException("至少需要一行明细");
    const customer = await this.prisma.customer.findUnique({ where: { code: input.customerCode } });
    if (!customer) throw new NotFoundException("客户不存在");
    const warehouse = await this.prisma.warehouse.findUnique({
      where: { code: input.warehouseCode ?? "WH-MAIN" },
    });
    if (!warehouse) throw new NotFoundException("仓库不存在");

    return this.prisma.$transaction(async (tx) => {
      const lines = [];
      for (const line of input.lines) {
        if (!Number.isFinite(line.qty) || line.qty <= 0) throw new BadRequestException("数量必须大于 0");
        const item = await tx.item.findUnique({ where: { sku: line.sku } });
        if (!item) throw new NotFoundException(`物料不存在：${line.sku}`);
        lines.push({
          itemId: item.id,
          qty: line.qty,
          price: line.price ?? (num(item.listPrice) || num(item.unitCost)),
          taxRate: line.taxRate ?? 0.13,
        });
      }
      const order = await tx.salesOrder.create({
        data: {
          docNo: await nextDocNo(tx, "SO"),
          customerId: customer.id,
          warehouseId: warehouse.id,
          status: "draft",
          note: input.note,
          createdById: input.userId,
          lines: { create: lines },
        },
        include: { customer: true, warehouse: true, lines: { include: { item: true } } },
      });
      return this.present(order);
    });
  }

  /**
   * 确认销售订单。可用量不足时拒绝。
   * @param id 订单主键
   * @returns 确认后的订单
   */
  async confirm(id: string) {
    return this.prisma.$transaction(async (tx) => {
      const order = await tx.salesOrder.findUnique({
        where: { id },
        include: { customer: true, warehouse: true, lines: { include: { item: true } } },
      });
      if (!order) throw new NotFoundException("销售订单不存在");
      if (order.status !== "draft") throw new BadRequestException("只有草稿可以确认");
      for (const line of order.lines) {
        const balance = await lockBalance(tx, order.warehouseId, line.itemId);
        const { onHand, allocated } = balanceQty(balance);
        const available = onHand - allocated;
        if (num(line.qty) > available + 1e-9) {
          throw new BadRequestException(`${line.item.sku} 可用库存不足，现有 ${available}，请求占用 ${num(line.qty)}`);
        }
        await tx.inventoryBalance.update({
          where: { id: balance.id },
          data: { allocated: allocated + num(line.qty) },
        });
      }
      const updated = await tx.salesOrder.update({
        where: { id },
        data: { status: "confirmed" },
        include: { customer: true, warehouse: true, lines: { include: { item: true } } },
      });
      return this.present(updated);
    });
  }

  /**
   * 按订单发货。部分发货时只发指定行数量。
   * @param id 订单主键
   * @param lines 发货明细，缺省发全部未发数量
   * @param userId 操作人
   * @returns 出库单据和更新后的订单
   */
  async ship(id: string, lines?: Array<{ lineId: string; qty: number }>, userId?: string) {
    return this.prisma.$transaction(async (tx) => {
      const order = await tx.salesOrder.findUnique({
        where: { id },
        include: { customer: true, warehouse: true, lines: { include: { item: true } } },
      });
      if (!order) throw new NotFoundException("销售订单不存在");
      if (!["confirmed", "partial"].includes(order.status)) throw new BadRequestException("订单状态不能发货");

      const shipMap = new Map(lines?.map((line) => [line.lineId, line.qty]) ?? []);
      const toShip = order.lines
        .map((line) => {
          const open = num(line.qty) - num(line.shippedQty);
          const qty = shipMap.size ? shipMap.get(line.id) ?? 0 : open;
          return { line, qty };
        })
        .filter((row) => row.qty > 0);

      if (!toShip.length) throw new BadRequestException("没有可发货数量");
      for (const row of toShip) {
        const open = num(row.line.qty) - num(row.line.shippedQty);
        if (row.qty > open + 1e-9) throw new BadRequestException(`${row.line.item.sku} 发货超过未发数量`);
      }

      const posted = await postStockDocument(tx, {
        type: "outbound",
        source: "manual",
        warehouseId: order.warehouseId,
        sourceType: "sales_delivery",
        sourceId: order.id,
        note: `销售发货 ${order.docNo}`,
        userId,
        releaseAllocated: true,
        demandSign: 1,
        lines: toShip.map((row) => ({
          itemId: row.line.itemId,
          qty: row.qty,
          price: num(row.line.price),
          taxRate: num(row.line.taxRate),
          unitCost: num(row.line.item.unitCost),
          orderLineId: row.line.id,
        })),
      });

      for (const row of toShip) {
        await tx.salesOrderLine.update({
          where: { id: row.line.id },
          data: { shippedQty: num(row.line.shippedQty) + row.qty },
        });
      }

      const refreshed = await tx.salesOrder.findUniqueOrThrow({
        where: { id },
        include: { customer: true, warehouse: true, lines: { include: { item: true } } },
      });
      const allShipped = refreshed.lines.every((line) => num(line.shippedQty) + 1e-9 >= num(line.qty));
      const anyShipped = refreshed.lines.some((line) => num(line.shippedQty) > 0);
      const status = allShipped ? "shipped" : anyShipped ? "partial" : order.status;
      const updated = await tx.salesOrder.update({
        where: { id },
        data: { status },
        include: { customer: true, warehouse: true, lines: { include: { item: true } } },
      });

      const cogs = money(posted.lines.reduce((sum, line) => sum + line.qty * line.unitCost, 0));
      await this.ledger.post(tx, {
        date: new Date(),
        sourceType: "sales_delivery",
        sourceId: posted.id,
        memo: `销售出库 ${posted.docNo}`,
        lines: [
          { code: "6401", debit: cogs, credit: 0 },
          { code: "1405", debit: 0, credit: cogs },
        ],
      });

      return { document: posted, order: this.present(updated) };
    });
  }

  /**
   * 销售退货：关联原出库行，做入库并按原成本回冲，需求记负。
   * @param stockDocumentId 原出库单据
   * @param lines 退货明细
   * @param userId 操作人
   * @returns 退货结果
   */
  async returnGoods(
    stockDocumentId: string,
    lines: Array<{ stockLineId: string; qty: number }>,
    userId?: string,
  ) {
    return this.prisma.$transaction(async (tx) => {
      const document = await tx.stockDocument.findUnique({
        where: { id: stockDocumentId },
        include: { lines: { include: { item: true } } },
      });
      if (!document || document.type !== "outbound" || document.sourceType !== "sales_delivery") {
        throw new BadRequestException("只能对销售出库单退货");
      }
      const byId = new Map(document.lines.map((line) => [line.id, line]));
      const resolved = lines.map((line) => {
        const stockLine = byId.get(line.stockLineId);
        if (!stockLine) throw new NotFoundException("出库明细不存在");
        const open = num(stockLine.qty) - num(stockLine.returnedQty);
        if (line.qty <= 0 || line.qty > open + 1e-9) throw new BadRequestException("退货数量不合法");
        return { stockLine, qty: line.qty };
      });

      const posted = await postStockDocument(tx, {
        type: "inbound",
        source: "manual",
        warehouseId: document.warehouseId,
        sourceType: "sales_return",
        sourceId: document.id,
        note: `销售退货 ${document.docNo}`,
        userId,
        demandSign: -1,
        lines: resolved.map((row) => ({
          itemId: row.stockLine.itemId,
          qty: row.qty,
          price: num(row.stockLine.price),
          taxRate: num(row.stockLine.taxRate),
          unitCost: num(row.stockLine.unitCost),
        })),
      });

      for (const row of resolved) {
        await tx.stockDocumentLine.update({
          where: { id: row.stockLine.id },
          data: { returnedQty: num(row.stockLine.returnedQty) + row.qty },
        });
        if (row.stockLine.orderLineId) {
          const orderLine = await tx.salesOrderLine.findUnique({ where: { id: row.stockLine.orderLineId } });
          if (orderLine) {
            await tx.salesOrderLine.update({
              where: { id: orderLine.id },
              data: { shippedQty: Math.max(0, num(orderLine.shippedQty) - row.qty) },
            });
          }
        }
      }

      const ret = await tx.stockReturn.create({
        data: {
          docNo: await nextDocNo(tx, "SR"),
          kind: "sales",
          stockDocumentId: document.id,
          note: `销售退货 ${document.docNo}`,
          lines: {
            create: resolved.map((row) => ({
              stockLineId: row.stockLine.id,
              qty: row.qty,
              price: num(row.stockLine.price),
            })),
          },
        },
      });

      const cogs = money(resolved.reduce((sum, row) => sum + row.qty * num(row.stockLine.unitCost), 0));
      await this.ledger.post(tx, {
        date: new Date(),
        sourceType: "sales_return",
        sourceId: posted.id,
        memo: `销售退货 ${posted.docNo}`,
        lines: [
          { code: "1405", debit: cogs, credit: 0 },
          { code: "6401", debit: 0, credit: cogs },
        ],
      });

      return { return: ret, document: posted };
    });
  }

  private present(
    row: Prisma.SalesOrderGetPayload<{
      include: { customer: true; warehouse: true; lines: { include: { item: true } } };
    }>,
  ) {
    return {
      id: row.id,
      docNo: row.docNo,
      status: row.status,
      note: row.note,
      createdAt: row.createdAt.toISOString(),
      customer: { id: row.customer.id, code: row.customer.code, name: row.customer.name },
      warehouse: { id: row.warehouse.id, code: row.warehouse.code, name: row.warehouse.name },
      lines: row.lines.map((line) => ({
        id: line.id,
        sku: line.item.sku,
        name: line.item.name,
        qty: num(line.qty),
        shippedQty: num(line.shippedQty),
        openQty: num(line.qty) - num(line.shippedQty),
        price: num(line.price),
        taxRate: num(line.taxRate),
      })),
    };
  }
}
