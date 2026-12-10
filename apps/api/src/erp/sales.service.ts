import { BadRequestException, Injectable, NotFoundException } from "@nestjs/common";
import { Prisma } from "../generated/prisma/client";
import { num } from "../common/numbers";
import { PrismaService } from "../prisma/prisma.module";
import { assertTenantWarehouse, requireCompanyId, type TenantScope } from "../company/tenant";
import { AuditService } from "./audit.service";
import { balanceQty, ensureDefaultLocation, lockBalance } from "./balance";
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
  scope?: TenantScope;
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
    private readonly audit: AuditService,
  ) {}

  /**
   * 列出销售订单。
   * @param scope 租户范围
   * @returns 订单列表
   */
  async list(scope?: TenantScope) {
    const companyId = requireCompanyId(scope);
    const rows = await this.prisma.salesOrder.findMany({
      where: { warehouse: { companyId } },
      orderBy: { createdAt: "desc" },
      include: { customer: true, warehouse: true, lines: { include: { item: true } } },
    });
    return rows.map((row) => this.present(row));
  }

  /**
   * 读取一张销售订单。
   * @param id 订单主键
   * @param scope 租户范围
   * @returns 订单
   */
  async get(id: string, scope?: TenantScope) {
    const row = await this.prisma.salesOrder.findUnique({
      where: { id },
      include: { customer: true, warehouse: true, lines: { include: { item: true } } },
    });
    if (!row) throw new NotFoundException("销售订单不存在");
    assertTenantWarehouse(scope, row.warehouse);
    return this.present(row);
  }

  /**
   * 新建草稿销售订单。行上默认带出物料销售价。
   * @param input 客户、仓库和明细
   * @returns 草稿订单
   */
  async create(input: CreateSalesInput) {
    if (!input.lines.length) throw new BadRequestException("至少需要一行明细");
    const companyId = requireCompanyId(input.scope);
    const customer = await this.prisma.customer.findUnique({
      where: { companyId_code: { companyId, code: input.customerCode } },
    });
    if (!customer) throw new NotFoundException("客户不存在");
    const warehouse = await this.prisma.warehouse.findUnique({
      where: { companyId_code: { companyId, code: input.warehouseCode ?? "WH-MAIN" } },
    });
    if (!warehouse) throw new NotFoundException("仓库不存在");
    assertTenantWarehouse(input.scope, warehouse);

    return this.prisma.$transaction(async (tx) => {
      const lines = [];
      for (const line of input.lines) {
        if (!Number.isFinite(line.qty) || line.qty <= 0) throw new BadRequestException("数量必须大于 0");
        const item = await tx.item.findUnique({ where: { companyId_sku: { companyId, sku: line.sku } } });
        if (!item) throw new NotFoundException(`物料不存在：${line.sku}`);
        if (item.status !== "active") throw new BadRequestException(`物料已下架，不能销售：${line.sku}`);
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
      await this.audit.write(tx, {
        companyId: warehouse.companyId,
        actorId: input.userId,
        action: "create",
        entityType: "sales_order",
        entityId: order.id,
        after: { docNo: order.docNo, status: "draft" },
      });
      return this.present(order);
    });
  }

  /**
   * 确认销售订单。可用量不足时拒绝，并按库位生成拣货建议。
   */
  async confirm(id: string, userId?: string, scope?: TenantScope) {
    return this.prisma.$transaction(async (tx) => {
      const order = await tx.salesOrder.findUnique({
        where: { id },
        include: { customer: true, warehouse: true, lines: { include: { item: true } } },
      });
      if (!order) throw new NotFoundException("销售订单不存在");
      assertTenantWarehouse(scope, order.warehouse);
      if (order.status !== "draft") throw new BadRequestException("只有草稿可以确认");
      for (const line of order.lines) {
        if (line.item.status !== "active") throw new BadRequestException(`物料已下架，不能销售：${line.item.sku}`);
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
      await this.replacePickList(tx, updated);
      await this.audit.write(tx, {
        companyId: order.warehouse.companyId,
        actorId: userId,
        action: "confirm",
        entityType: "sales_order",
        entityId: id,
        before: { status: "draft" },
        after: { status: "confirmed", docNo: updated.docNo },
      });
      return this.present(updated);
    });
  }

  /**
   * 反确认：仅已确认且尚未发货时可退回草稿并释放占用。
   */
  async unconfirm(id: string, userId?: string, scope?: TenantScope) {
    return this.prisma.$transaction(async (tx) => {
      const order = await tx.salesOrder.findUnique({
        where: { id },
        include: { customer: true, warehouse: true, lines: { include: { item: true } } },
      });
      if (!order) throw new NotFoundException("销售订单不存在");
      assertTenantWarehouse(scope, order.warehouse);
      if (order.status !== "confirmed") throw new BadRequestException("只有已确认且未发货的订单可以反确认");
      if (order.lines.some((line) => num(line.shippedQty) > 0)) {
        throw new BadRequestException("已有发货，不能反确认；请使用关闭释放剩余占用，或先办理退货");
      }
      for (const line of order.lines) {
        const balance = await lockBalance(tx, order.warehouseId, line.itemId);
        const { allocated } = balanceQty(balance);
        await tx.inventoryBalance.update({
          where: { id: balance.id },
          data: { allocated: Math.max(0, allocated - num(line.qty)) },
        });
      }
      await tx.pickList.deleteMany({ where: { salesOrderId: id } });
      const updated = await tx.salesOrder.update({
        where: { id },
        data: { status: "draft" },
        include: { customer: true, warehouse: true, lines: { include: { item: true } } },
      });
      await this.audit.write(tx, {
        companyId: order.warehouse.companyId,
        actorId: userId,
        action: "unconfirm",
        entityType: "sales_order",
        entityId: id,
        before: { status: "confirmed" },
        after: { status: "draft", docNo: updated.docNo },
      });
      return this.present(updated);
    });
  }

  /**
   * 关闭：释放未发占用，保留已发数量；状态变为 closed。
   */
  async close(id: string, userId?: string, scope?: TenantScope) {
    return this.prisma.$transaction(async (tx) => {
      const order = await tx.salesOrder.findUnique({
        where: { id },
        include: { customer: true, warehouse: true, lines: { include: { item: true } } },
      });
      if (!order) throw new NotFoundException("销售订单不存在");
      assertTenantWarehouse(scope, order.warehouse);
      if (!["confirmed", "partial"].includes(order.status)) {
        throw new BadRequestException("只有已确认或部分发货的订单可以关闭");
      }
      for (const line of order.lines) {
        const open = Math.max(0, num(line.qty) - num(line.shippedQty));
        if (open <= 1e-9) continue;
        const balance = await lockBalance(tx, order.warehouseId, line.itemId);
        const { allocated } = balanceQty(balance);
        await tx.inventoryBalance.update({
          where: { id: balance.id },
          data: { allocated: Math.max(0, allocated - open) },
        });
      }
      await tx.pickList.updateMany({ where: { salesOrderId: id }, data: { status: "done" } });
      const updated = await tx.salesOrder.update({
        where: { id },
        data: { status: "closed" },
        include: { customer: true, warehouse: true, lines: { include: { item: true } } },
      });
      await this.audit.write(tx, {
        companyId: order.warehouse.companyId,
        actorId: userId,
        action: "close",
        entityType: "sales_order",
        entityId: id,
        before: { status: order.status },
        after: { status: "closed", docNo: updated.docNo },
      });
      return this.present(updated);
    });
  }

  /**
   * 取消草稿销售订单。
   */
  async cancel(id: string, userId?: string, scope?: TenantScope) {
    return this.prisma.$transaction(async (tx) => {
      const order = await tx.salesOrder.findUnique({
        where: { id },
        include: { customer: true, warehouse: true, lines: { include: { item: true } } },
      });
      if (!order) throw new NotFoundException("销售订单不存在");
      assertTenantWarehouse(scope, order.warehouse);
      if (order.status !== "draft") throw new BadRequestException("只有草稿可以取消");
      const updated = await tx.salesOrder.update({
        where: { id },
        data: { status: "cancelled" },
        include: { customer: true, warehouse: true, lines: { include: { item: true } } },
      });
      await this.audit.write(tx, {
        companyId: order.warehouse.companyId,
        actorId: userId,
        action: "cancel",
        entityType: "sales_order",
        entityId: id,
        before: { status: "draft" },
        after: { status: "cancelled", docNo: updated.docNo },
      });
      return this.present(updated);
    });
  }

  /**
   * 读取销售订单的拣货建议。
   * @param id 订单主键
   * @returns 拣货单；尚未生成时为空
   */
  async picks(id: string, scope?: TenantScope) {
    const order = await this.prisma.salesOrder.findUnique({
      where: { id },
      include: { warehouse: true },
    });
    if (!order) throw new NotFoundException("销售订单不存在");
    assertTenantWarehouse(scope, order.warehouse);
    return this.presentPicks(
      await this.prisma.pickList.findUnique({
        where: { salesOrderId: id },
        include: { lines: { include: { item: true, location: true } } },
      }),
    );
  }

  /**
   * 按当前库位现存重算拣货建议。已全部发货的订单不再重算。
   * @param id 订单主键
   * @returns 拣货单
   */
  async rebuildPicks(id: string, scope?: TenantScope) {
    return this.prisma.$transaction(async (tx) => {
      const order = await tx.salesOrder.findUnique({
        where: { id },
        include: { warehouse: true, lines: true },
      });
      if (!order) throw new NotFoundException("销售订单不存在");
      assertTenantWarehouse(scope, order.warehouse);
      if (!["confirmed", "partial"].includes(order.status)) {
        throw new BadRequestException("只有已确认的订单可以生成拣货建议");
      }
      await this.replacePickList(tx, order);
      return this.presentPicks(
        await tx.pickList.findUnique({
          where: { salesOrderId: id },
          include: { lines: { include: { item: true, location: true } } },
        }),
      );
    });
  }

  /**
   * 按订单发货。部分发货时只发指定行数量。
   * @param id 订单主键
   * @param lines 发货明细，缺省发全部未发数量
   * @param userId 操作人
   * @returns 出库单据和更新后的订单
   */
  async ship(
    id: string,
    lines?: Array<{ lineId: string; qty: number; locationId?: string; locationCode?: string }>,
    userId?: string,
    scope?: TenantScope,
  ) {
    return this.prisma.$transaction(async (tx) => {
      const order = await tx.salesOrder.findUnique({
        where: { id },
        include: { customer: true, warehouse: true, lines: { include: { item: true } } },
      });
      if (!order) throw new NotFoundException("销售订单不存在");
      assertTenantWarehouse(scope, order.warehouse);
      if (!["confirmed", "partial"].includes(order.status)) throw new BadRequestException("订单状态不能发货");

      type ShipRow = {
        line: (typeof order.lines)[number];
        qty: number;
        locationId?: string;
        locationCode?: string;
      };
      const toShip: ShipRow[] = [];
      if (lines?.length) {
        // 同一订单行可拆到多个库位，按条目累加。
        for (const override of lines) {
          if (!(override.qty > 0)) continue;
          const line = order.lines.find((row) => row.id === override.lineId);
          if (!line) throw new BadRequestException("发货明细不属于本订单");
          toShip.push({
            line,
            qty: override.qty,
            locationId: override.locationId,
            locationCode: override.locationCode,
          });
        }
      } else {
        for (const line of order.lines) {
          const open = num(line.qty) - num(line.shippedQty);
          if (open > 0) toShip.push({ line, qty: open });
        }
      }

      if (!toShip.length) throw new BadRequestException("没有可发货数量");
      const shipSumByLine = new Map<string, number>();
      for (const row of toShip) {
        shipSumByLine.set(row.line.id, (shipSumByLine.get(row.line.id) ?? 0) + row.qty);
      }
      for (const [lineId, total] of shipSumByLine) {
        const line = order.lines.find((row) => row.id === lineId)!;
        const open = num(line.qty) - num(line.shippedQty);
        if (total > open + 1e-9) throw new BadRequestException(`${line.item.sku} 发货超过未发数量`);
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
          locationId: row.locationId,
          locationCode: row.locationCode,
        })),
      });

      for (const [lineId, total] of shipSumByLine) {
        const line = order.lines.find((row) => row.id === lineId)!;
        await tx.salesOrderLine.update({
          where: { id: lineId },
          data: { shippedQty: num(line.shippedQty) + total },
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
      if (status === "shipped") {
        await tx.pickList.updateMany({ where: { salesOrderId: id }, data: { status: "done" } });
      }
      await this.audit.write(tx, {
        companyId: order.warehouse.companyId,
        actorId: userId,
        action: "ship",
        entityType: "sales_order",
        entityId: id,
        after: { status, docNo: posted.docNo },
      });

      const cogs = money(posted.lines.reduce((sum, line) => sum + line.qty * line.unitCost, 0));
      await this.ledger.post(tx, {
        companyId: order.warehouse.companyId,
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
    scope?: TenantScope,
  ) {
    return this.prisma.$transaction(async (tx) => {
      const document = await tx.stockDocument.findUnique({
        where: { id: stockDocumentId },
        include: { warehouse: true, lines: { include: { item: true } } },
      });
      if (!document || document.type !== "outbound" || document.sourceType !== "sales_delivery") {
        throw new BadRequestException("只能对销售出库单退货");
      }
      assertTenantWarehouse(scope, document.warehouse);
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
          locationId: row.stockLine.locationId ?? undefined,
        })),
      });

      const orderIds = new Set<string>();
      for (const row of resolved) {
        await tx.stockDocumentLine.update({
          where: { id: row.stockLine.id },
          data: { returnedQty: num(row.stockLine.returnedQty) + row.qty },
        });
        if (row.stockLine.orderLineId) {
          const orderLine = await tx.salesOrderLine.findUnique({
            where: { id: row.stockLine.orderLineId },
            include: { order: true },
          });
          if (orderLine) {
            await tx.salesOrderLine.update({
              where: { id: orderLine.id },
              data: { shippedQty: Math.max(0, num(orderLine.shippedQty) - row.qty) },
            });
            if (!["closed", "cancelled", "draft"].includes(orderLine.order.status)) {
              const balance = await lockBalance(tx, document.warehouseId, orderLine.itemId);
              const { allocated } = balanceQty(balance);
              await tx.inventoryBalance.update({
                where: { id: balance.id },
                data: { allocated: allocated + row.qty },
              });
            }
            orderIds.add(orderLine.orderId);
          }
        }
      }

      for (const orderId of orderIds) {
        const refreshed = await tx.salesOrder.findUniqueOrThrow({
          where: { id: orderId },
          include: { lines: true },
        });
        if (["closed", "cancelled", "draft"].includes(refreshed.status)) continue;
        const allShipped = refreshed.lines.every((line) => num(line.shippedQty) + 1e-9 >= num(line.qty));
        const anyShipped = refreshed.lines.some((line) => num(line.shippedQty) > 0);
        const status = allShipped ? "shipped" : anyShipped ? "partial" : "confirmed";
        await tx.salesOrder.update({ where: { id: orderId }, data: { status } });
        if (status !== "shipped") {
          await tx.pickList.updateMany({ where: { salesOrderId: orderId }, data: { status: "open" } });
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
        companyId: document.warehouse.companyId,
        date: new Date(),
        sourceType: "sales_return",
        sourceId: posted.id,
        memo: `销售退货 ${posted.docNo}`,
        lines: [
          { code: "1405", debit: cogs, credit: 0 },
          { code: "6401", debit: 0, credit: cogs },
        ],
      });
      await this.audit.write(tx, {
        companyId: document.warehouse.companyId,
        actorId: userId,
        action: "sales_return",
        entityType: "stock_document",
        entityId: document.id,
        after: { returnDocNo: ret.docNo, postedDocNo: posted.docNo },
      });

      return { return: ret, document: posted };
    });
  }

  private async replacePickList(
    tx: Prisma.TransactionClient,
    order: { id: string; warehouseId: string; lines: Array<{ id: string; itemId: string; qty: Prisma.Decimal | number }> },
  ) {
    await tx.pickList.deleteMany({ where: { salesOrderId: order.id } });
    const fallback = await ensureDefaultLocation(tx, order.warehouseId);
    const pickLines: Array<{ orderLineId: string; itemId: string; locationId: string; qty: number }> = [];
    for (const line of order.lines) {
      let remaining = num(line.qty);
      const locations = await tx.inventoryLocationBalance.findMany({
        where: { warehouseId: order.warehouseId, itemId: line.itemId, onHand: { gt: 0 } },
        orderBy: { onHand: "desc" },
      });
      for (const location of locations) {
        if (remaining <= 1e-9) break;
        const take = Math.min(remaining, num(location.onHand));
        if (take <= 1e-9) continue;
        pickLines.push({
          orderLineId: line.id,
          itemId: line.itemId,
          locationId: location.locationId,
          qty: take,
        });
        remaining -= take;
      }
      if (remaining > 1e-9) {
        pickLines.push({
          orderLineId: line.id,
          itemId: line.itemId,
          locationId: fallback.id,
          qty: remaining,
        });
      }
    }
    await tx.pickList.create({
      data: {
        salesOrderId: order.id,
        status: "open",
        lines: { create: pickLines },
      },
    });
  }

  private presentPicks(
    row: Prisma.PickListGetPayload<{ include: { lines: { include: { item: true; location: true } } } }> | null,
  ) {
    if (!row) return null;
    return {
      id: row.id,
      status: row.status,
      salesOrderId: row.salesOrderId,
      lines: row.lines.map((line) => ({
        id: line.id,
        orderLineId: line.orderLineId,
        sku: line.item.sku,
        name: line.item.name,
        locationId: line.locationId,
        locationCode: line.location.code,
        qty: num(line.qty),
      })),
    };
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
