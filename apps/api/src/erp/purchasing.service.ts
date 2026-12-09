import { BadRequestException, Injectable, NotFoundException } from "@nestjs/common";
import { Prisma } from "../generated/prisma/client";
import { num } from "../common/numbers";
import { PrismaService } from "../prisma/prisma.module";
import { assertTenantWarehouse, requireCompanyId, type TenantScope } from "../company/tenant";
import { AuditService } from "./audit.service";
import { balanceQty, lockBalance } from "./balance";
import { postStockDocument } from "./inventory-posting";
import { LedgerService } from "./ledger.service";
import { money } from "./money";
import { nextDocNo } from "./numbering";

export interface PurchaseLineInput {
  sku: string;
  qty: number;
  price?: number;
  taxRate?: number;
}

export interface CreatePurchaseInput {
  supplierCode: string;
  warehouseCode?: string;
  note?: string;
  lines: PurchaseLineInput[];
  userId?: string;
  scope?: TenantScope;
}

/**
 * 采购订单：确认增加在途，收货走库存入库并减少在途。
 */
@Injectable()
export class PurchasingService {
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
   * 列出采购订单。
   * @param scope 租户范围
   * @returns 订单列表
   */
  async list(scope?: TenantScope) {
    const companyId = requireCompanyId(scope);
    const rows = await this.prisma.purchaseOrder.findMany({
      where: { warehouse: { companyId } },
      orderBy: { createdAt: "desc" },
      include: { supplier: true, warehouse: true, lines: { include: { item: true } } },
    });
    return rows.map((row) => this.present(row));
  }

  /**
   * 读取一张采购订单。
   * @param id 订单主键
   * @param scope 租户范围
   * @returns 订单
   */
  async get(id: string, scope?: TenantScope) {
    const row = await this.prisma.purchaseOrder.findUnique({
      where: { id },
      include: { supplier: true, warehouse: true, lines: { include: { item: true } } },
    });
    if (!row) throw new NotFoundException("采购订单不存在");
    assertTenantWarehouse(scope, row.warehouse);
    return this.present(row);
  }

  /**
   * 新建草稿采购订单。行上默认带出供应商采购价。
   * @param input 供应商、仓库和明细
   * @returns 草稿订单
   */
  async create(input: CreatePurchaseInput) {
    if (!input.lines.length) throw new BadRequestException("至少需要一行明细");
    const companyId = requireCompanyId(input.scope);
    const supplier = await this.prisma.supplier.findUnique({
      where: { companyId_code: { companyId, code: input.supplierCode } },
    });
    if (!supplier) throw new NotFoundException("供应商不存在");
    const warehouse = await this.prisma.warehouse.findUnique({
      where: { companyId_code: { companyId, code: input.warehouseCode ?? "WH-MAIN" } },
    });
    if (!warehouse) throw new NotFoundException("仓库不存在");
    assertTenantWarehouse(input.scope, warehouse);

    return this.prisma.$transaction(async (tx) => {
      const lines = [];
      for (const line of input.lines) {
        if (!Number.isFinite(line.qty) || line.qty <= 0) throw new BadRequestException("数量必须大于 0");
        const item = await tx.item.findUnique({
          where: { companyId_sku: { companyId, sku: line.sku } },
          include: { suppliers: { where: { supplierId: supplier.id } } },
        });
        if (!item) throw new NotFoundException(`物料不存在：${line.sku}`);
        const link = item.suppliers[0];
        lines.push({
          itemId: item.id,
          qty: line.qty,
          price: line.price ?? (num(link?.price) || num(item.unitCost)),
          taxRate: line.taxRate ?? 0.13,
        });
      }
      const order = await tx.purchaseOrder.create({
        data: {
          docNo: await nextDocNo(tx, "PO"),
          supplierId: supplier.id,
          warehouseId: warehouse.id,
          status: "draft",
          note: input.note,
          createdById: input.userId,
          lines: { create: lines },
        },
        include: { supplier: true, warehouse: true, lines: { include: { item: true } } },
      });
      await this.audit.write(tx, {
        companyId,
        actorId: input.userId,
        action: "create",
        entityType: "purchase_order",
        entityId: order.id,
        after: { docNo: order.docNo, status: "draft" },
      });
      return this.present(order);
    });
  }

  /**
   * 确认采购订单，按未收数量增加在途。
   */
  async confirm(id: string, userId?: string, scope?: TenantScope) {
    return this.prisma.$transaction(async (tx) => {
      const order = await tx.purchaseOrder.findUnique({
        where: { id },
        include: { supplier: true, warehouse: true, lines: { include: { item: true } } },
      });
      if (!order) throw new NotFoundException("采购订单不存在");
      assertTenantWarehouse(scope, order.warehouse);
      if (order.status !== "draft") throw new BadRequestException("只有草稿可以确认");
      for (const line of order.lines) {
        const balance = await lockBalance(tx, order.warehouseId, line.itemId);
        const { inTransit } = balanceQty(balance);
        await tx.inventoryBalance.update({
          where: { id: balance.id },
          data: { inTransit: inTransit + num(line.qty) },
        });
      }
      const updated = await tx.purchaseOrder.update({
        where: { id },
        data: { status: "confirmed" },
        include: { supplier: true, warehouse: true, lines: { include: { item: true } } },
      });
      await this.audit.write(tx, {
        companyId: order.warehouse.companyId,
        actorId: userId,
        action: "confirm",
        entityType: "purchase_order",
        entityId: id,
        before: { status: "draft" },
        after: { status: "confirmed", docNo: updated.docNo },
      });
      return this.present(updated);
    });
  }

  /**
   * 反确认：仅已确认且尚未收货时可退回草稿并释放在途。
   */
  async unconfirm(id: string, userId?: string, scope?: TenantScope) {
    return this.prisma.$transaction(async (tx) => {
      const order = await tx.purchaseOrder.findUnique({
        where: { id },
        include: { supplier: true, warehouse: true, lines: { include: { item: true } } },
      });
      if (!order) throw new NotFoundException("采购订单不存在");
      assertTenantWarehouse(scope, order.warehouse);
      if (order.status !== "confirmed") throw new BadRequestException("只有已确认且未收货的订单可以反确认");
      if (order.lines.some((line) => num(line.receivedQty) > 0)) {
        throw new BadRequestException("已有收货，不能反确认；请使用关闭释放剩余在途，或先办理退货");
      }
      for (const line of order.lines) {
        const balance = await lockBalance(tx, order.warehouseId, line.itemId);
        const { inTransit } = balanceQty(balance);
        await tx.inventoryBalance.update({
          where: { id: balance.id },
          data: { inTransit: Math.max(0, inTransit - num(line.qty)) },
        });
      }
      const updated = await tx.purchaseOrder.update({
        where: { id },
        data: { status: "draft" },
        include: { supplier: true, warehouse: true, lines: { include: { item: true } } },
      });
      await this.audit.write(tx, {
        companyId: order.warehouse.companyId,
        actorId: userId,
        action: "unconfirm",
        entityType: "purchase_order",
        entityId: id,
        before: { status: "confirmed" },
        after: { status: "draft", docNo: updated.docNo },
      });
      return this.present(updated);
    });
  }

  /**
   * 关闭：释放未收在途，保留已收数量；状态变为 closed。
   */
  async close(id: string, userId?: string, scope?: TenantScope) {
    return this.prisma.$transaction(async (tx) => {
      const order = await tx.purchaseOrder.findUnique({
        where: { id },
        include: { supplier: true, warehouse: true, lines: { include: { item: true } } },
      });
      if (!order) throw new NotFoundException("采购订单不存在");
      assertTenantWarehouse(scope, order.warehouse);
      if (!["confirmed", "partial"].includes(order.status)) {
        throw new BadRequestException("只有已确认或部分收货的订单可以关闭");
      }
      for (const line of order.lines) {
        const open = Math.max(0, num(line.qty) - num(line.receivedQty));
        if (open <= 1e-9) continue;
        const balance = await lockBalance(tx, order.warehouseId, line.itemId);
        const { inTransit } = balanceQty(balance);
        await tx.inventoryBalance.update({
          where: { id: balance.id },
          data: { inTransit: Math.max(0, inTransit - open) },
        });
      }
      const updated = await tx.purchaseOrder.update({
        where: { id },
        data: { status: "closed" },
        include: { supplier: true, warehouse: true, lines: { include: { item: true } } },
      });
      await this.audit.write(tx, {
        companyId: order.warehouse.companyId,
        actorId: userId,
        action: "close",
        entityType: "purchase_order",
        entityId: id,
        before: { status: order.status },
        after: { status: "closed", docNo: updated.docNo },
      });
      return this.present(updated);
    });
  }

  /**
   * 取消草稿采购订单。
   */
  async cancel(id: string, userId?: string, scope?: TenantScope) {
    return this.prisma.$transaction(async (tx) => {
      const order = await tx.purchaseOrder.findUnique({
        where: { id },
        include: { supplier: true, warehouse: true, lines: { include: { item: true } } },
      });
      if (!order) throw new NotFoundException("采购订单不存在");
      assertTenantWarehouse(scope, order.warehouse);
      if (order.status !== "draft") throw new BadRequestException("只有草稿可以取消");
      const updated = await tx.purchaseOrder.update({
        where: { id },
        data: { status: "cancelled" },
        include: { supplier: true, warehouse: true, lines: { include: { item: true } } },
      });
      await this.audit.write(tx, {
        companyId: order.warehouse.companyId,
        actorId: userId,
        action: "cancel",
        entityType: "purchase_order",
        entityId: id,
        before: { status: "draft" },
        after: { status: "cancelled", docNo: updated.docNo },
      });
      return this.present(updated);
    });
  }

  /**
   * 按订单收货。部分收货时只收指定行数量。
   * @param id 订单主键
   * @param lines 收货明细，缺省收全部未收数量
   * @param userId 操作人
   * @returns 入库单据和更新后的订单
   */
  async receive(
    id: string,
    lines?: Array<{ lineId: string; qty: number; locationId?: string; locationCode?: string }>,
    userId?: string,
    scope?: TenantScope,
  ) {
    return this.prisma.$transaction(async (tx) => {
      const order = await tx.purchaseOrder.findUnique({
        where: { id },
        include: { supplier: true, warehouse: true, lines: { include: { item: true } } },
      });
      if (!order) throw new NotFoundException("采购订单不存在");
      assertTenantWarehouse(scope, order.warehouse);
      if (!["confirmed", "partial"].includes(order.status)) throw new BadRequestException("订单状态不能收货");

      const receiveMap = new Map(lines?.map((line) => [line.lineId, line]) ?? []);
      const toReceive = order.lines
        .map((line) => {
          const open = num(line.qty) - num(line.receivedQty);
          const override = receiveMap.get(line.id);
          const qty = receiveMap.size ? override?.qty ?? 0 : open;
          return {
            line,
            qty,
            locationId: override?.locationId,
            locationCode: override?.locationCode,
          };
        })
        .filter((row) => row.qty > 0);

      if (!toReceive.length) throw new BadRequestException("没有可收货数量");
      for (const row of toReceive) {
        const open = num(row.line.qty) - num(row.line.receivedQty);
        if (row.qty > open + 1e-9) throw new BadRequestException(`${row.line.item.sku} 收货超过未收数量`);
      }

      const posted = await postStockDocument(tx, {
        type: "inbound",
        source: "manual",
        warehouseId: order.warehouseId,
        sourceType: "purchase_receipt",
        sourceId: order.id,
        note: `采购收货 ${order.docNo}`,
        userId,
        reduceInTransit: true,
        applyMovingAverage: true,
        lines: toReceive.map((row) => ({
          itemId: row.line.itemId,
          qty: row.qty,
          price: num(row.line.price),
          taxRate: num(row.line.taxRate),
          orderLineId: row.line.id,
          locationId: row.locationId,
          locationCode: row.locationCode,
        })),
      });

      for (const row of toReceive) {
        await tx.purchaseOrderLine.update({
          where: { id: row.line.id },
          data: { receivedQty: num(row.line.receivedQty) + row.qty },
        });
      }

      const refreshed = await tx.purchaseOrder.findUniqueOrThrow({
        where: { id },
        include: { supplier: true, warehouse: true, lines: { include: { item: true } } },
      });
      const allReceived = refreshed.lines.every((line) => num(line.receivedQty) + 1e-9 >= num(line.qty));
      const anyReceived = refreshed.lines.some((line) => num(line.receivedQty) > 0);
      const status = allReceived ? "received" : anyReceived ? "partial" : order.status;
      const updated = await tx.purchaseOrder.update({
        where: { id },
        data: { status },
        include: { supplier: true, warehouse: true, lines: { include: { item: true } } },
      });
      await this.audit.write(tx, {
        companyId: order.warehouse.companyId,
        actorId: userId,
        action: "receive",
        entityType: "purchase_order",
        entityId: id,
        after: { status, docNo: posted.docNo },
      });

      const amount = money(posted.lines.reduce((sum, line) => sum + line.qty * line.price, 0));
      await this.ledger.post(tx, {
        companyId: order.warehouse.companyId,
        date: new Date(),
        sourceType: "purchase_receipt",
        sourceId: posted.id,
        memo: `采购入库 ${posted.docNo}`,
        lines: [
          { code: "1405", debit: amount, credit: 0 },
          { code: "2203", debit: 0, credit: amount },
        ],
      });

      return { document: posted, order: this.present(updated) };
    });
  }

  /**
   * 按补货建议生成草稿采购订单。确认仍由人做。
   * @param supplierCode 供应商编码
   * @param lines 明细
   * @param userId 操作人
   * @returns 草稿订单
   */
  async createDraftFromSuggestion(
    supplierCode: string,
    lines: PurchaseLineInput[],
    userId?: string,
    scope?: TenantScope,
  ) {
    return this.create({ supplierCode, lines, userId, scope, note: "补货建议生成" });
  }

  /**
   * 采购退货：关联原入库行，做出库并回冲移动平均与暂估。
   * @param stockDocumentId 原入库单据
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
      if (!document || document.type !== "inbound" || document.sourceType !== "purchase_receipt") {
        throw new BadRequestException("只能对采购入库单退货");
      }
      assertTenantWarehouse(scope, document.warehouse);
      const byId = new Map(document.lines.map((line) => [line.id, line]));
      const resolved = lines.map((line) => {
        const stockLine = byId.get(line.stockLineId);
        if (!stockLine) throw new NotFoundException("入库明细不存在");
        const open = num(stockLine.qty) - num(stockLine.returnedQty);
        if (line.qty <= 0 || line.qty > open + 1e-9) throw new BadRequestException("退货数量不合法");
        return { stockLine, qty: line.qty };
      });

      const posted = await postStockDocument(tx, {
        type: "outbound",
        source: "manual",
        warehouseId: document.warehouseId,
        sourceType: "purchase_return",
        sourceId: document.id,
        note: `采购退货 ${document.docNo}`,
        userId,
        applyMovingAverage: true,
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
          const orderLine = await tx.purchaseOrderLine.findUnique({
            where: { id: row.stockLine.orderLineId },
            include: { order: true },
          });
          if (orderLine) {
            await tx.purchaseOrderLine.update({
              where: { id: orderLine.id },
              data: { receivedQty: Math.max(0, num(orderLine.receivedQty) - row.qty) },
            });
            // 未关闭订单：退货后重新计入在途，便于再收货。
            if (!["closed", "cancelled", "draft"].includes(orderLine.order.status)) {
              const balance = await lockBalance(tx, document.warehouseId, orderLine.itemId);
              const { inTransit } = balanceQty(balance);
              await tx.inventoryBalance.update({
                where: { id: balance.id },
                data: { inTransit: inTransit + row.qty },
              });
            }
            orderIds.add(orderLine.orderId);
          }
        }
      }

      for (const orderId of orderIds) {
        const refreshed = await tx.purchaseOrder.findUniqueOrThrow({
          where: { id: orderId },
          include: { lines: true },
        });
        if (["closed", "cancelled", "draft"].includes(refreshed.status)) continue;
        const allReceived = refreshed.lines.every((line) => num(line.receivedQty) + 1e-9 >= num(line.qty));
        const anyReceived = refreshed.lines.some((line) => num(line.receivedQty) > 0);
        const status = allReceived ? "received" : anyReceived ? "partial" : "confirmed";
        await tx.purchaseOrder.update({ where: { id: orderId }, data: { status } });
      }

      const ret = await tx.stockReturn.create({
        data: {
          docNo: await nextDocNo(tx, "PR"),
          kind: "purchase",
          stockDocumentId: document.id,
          note: `采购退货 ${document.docNo}`,
          lines: {
            create: resolved.map((row) => ({
              stockLineId: row.stockLine.id,
              qty: row.qty,
              price: num(row.stockLine.price),
            })),
          },
        },
      });

      const amount = money(resolved.reduce((sum, row) => sum + row.qty * num(row.stockLine.price), 0));
      await this.ledger.post(tx, {
        companyId: document.warehouse.companyId,
        date: new Date(),
        sourceType: "purchase_return",
        sourceId: posted.id,
        memo: `采购退货 ${posted.docNo}`,
        lines: [
          { code: "2203", debit: amount, credit: 0 },
          { code: "1405", debit: 0, credit: amount },
        ],
      });
      await this.audit.write(tx, {
        companyId: document.warehouse.companyId,
        actorId: userId,
        action: "purchase_return",
        entityType: "stock_document",
        entityId: document.id,
        after: { returnDocNo: ret.docNo, postedDocNo: posted.docNo },
      });

      return { return: ret, document: posted };
    });
  }

  private present(
    row: Prisma.PurchaseOrderGetPayload<{
      include: { supplier: true; warehouse: true; lines: { include: { item: true } } };
    }>,
  ) {
    return {
      id: row.id,
      docNo: row.docNo,
      status: row.status,
      note: row.note,
      createdAt: row.createdAt.toISOString(),
      supplier: { id: row.supplier.id, code: row.supplier.code, name: row.supplier.name },
      warehouse: { id: row.warehouse.id, code: row.warehouse.code, name: row.warehouse.name },
      lines: row.lines.map((line) => ({
        id: line.id,
        sku: line.item.sku,
        name: line.item.name,
        qty: num(line.qty),
        receivedQty: num(line.receivedQty),
        openQty: num(line.qty) - num(line.receivedQty),
        price: num(line.price),
        taxRate: num(line.taxRate),
      })),
    };
  }
}
