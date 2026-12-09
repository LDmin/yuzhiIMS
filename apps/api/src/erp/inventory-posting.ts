import { BadRequestException, NotFoundException } from "@nestjs/common";
import { DocSourceType, Prisma, StockDocSource, StockDocType } from "../generated/prisma/client";
import { num } from "../common/numbers";
import { assertLocationQty, balanceQty, lockBalance, lockLocationBalance, resolveLocation } from "./balance";
import { recordSalesDemand } from "./demand";
import { assertOpenFiscalPeriod } from "./ledger.service";
import { movingAverage, unitCostOf } from "./money";
import { nextDocNo } from "./numbering";

export interface PostLineInput {
  sku?: string;
  itemId?: string;
  qty: number;
  price?: number;
  taxRate?: number;
  unitCost?: number;
  orderLineId?: string;
  locationId?: string;
  locationCode?: string;
}

export interface PostDocumentTxInput {
  type: StockDocType;
  source: StockDocSource;
  warehouseId: string;
  sourceType?: DocSourceType;
  sourceId?: string;
  note?: string;
  conversationId?: string;
  userId?: string;
  lines: PostLineInput[];
  /** 出库时额外释放占用；入库时额外减少在途。 */
  releaseAllocated?: boolean;
  reduceInTransit?: boolean;
  /** 销售出库 / 销售退货回写需求。 */
  demandSign?: 1 | -1 | 0;
  /** 采购入库 / 采购退货更新移动平均。 */
  applyMovingAverage?: boolean;
}

/**
 * 在已有事务里过账一张库存单据。仓级与库位现存一并改写。
 * @param tx 当前事务
 * @param input 单据与明细
 * @returns 已过账的单据和明细行
 */
export async function postStockDocument(tx: Prisma.TransactionClient, input: PostDocumentTxInput) {
  if (!input.lines.length) throw new BadRequestException("至少需要一行明细");
  const prefix = input.type === "inbound" ? "IN" : input.type === "outbound" ? "OUT" : "ADJ";
  const warehouse = await tx.warehouse.findUnique({ where: { id: input.warehouseId }, select: { companyId: true } });
  if (!warehouse) throw new NotFoundException("仓库不存在");
  await assertOpenFiscalPeriod(tx, warehouse.companyId);
  const resolved = [];
  for (const line of input.lines) {
    if (!Number.isFinite(line.qty) || line.qty === 0) throw new BadRequestException("数量必须是非 0 数字");
    if (input.type !== "adjust" && line.qty <= 0) throw new BadRequestException("入库和出库数量必须大于 0");
    const item = line.itemId
      ? await tx.item.findUnique({ where: { id: line.itemId } })
      : line.sku
        ? await tx.item.findUnique({ where: { companyId_sku: { companyId: warehouse.companyId, sku: line.sku } } })
        : null;
    if (!item) throw new NotFoundException(`物料不存在：${line.sku ?? line.itemId}`);
    if (item.companyId !== warehouse.companyId) throw new BadRequestException("物料不属于仓库所在公司");
    const location = await resolveLocation(tx, input.warehouseId, {
      locationId: line.locationId,
      locationCode: line.locationCode,
    });
    resolved.push({
      item,
      location,
      qty: line.qty,
      price: line.price ?? 0,
      taxRate: line.taxRate ?? 0,
      unitCost: line.unitCost,
      orderLineId: line.orderLineId,
    });
  }

  const document = await tx.stockDocument.create({
    data: {
      docNo: await nextDocNo(tx, prefix),
      type: input.type,
      source: input.source,
      warehouseId: input.warehouseId,
      sourceType: input.sourceType ?? "manual",
      sourceId: input.sourceId,
      note: input.note,
      createdById: input.userId,
      conversationId: input.conversationId,
    },
  });

  const posted = [];
  for (const line of resolved) {
    const balance = await lockBalance(tx, input.warehouseId, line.item.id);
    const locBalance = await lockLocationBalance(tx, input.warehouseId, line.location.id, line.item.id);
    const { onHand, allocated, inTransit } = balanceQty(balance);
    const locOnHand = num(locBalance.onHand);
    const currentCost = num(line.item.unitCost);
    const delta = input.type === "outbound" ? -line.qty : input.type === "inbound" ? line.qty : line.qty;
    const available = onHand - allocated;
    if (input.type === "outbound") {
      const free = input.releaseAllocated ? available + Math.min(allocated, line.qty) : available;
      if (line.qty > free + 1e-9) {
        throw new BadRequestException(`${line.item.sku} 可用库存不足，现有 ${available}，请求出库 ${line.qty}`);
      }
      assertLocationQty(line.item.sku, locOnHand, line.qty);
    }
    const nextOnHand = onHand + delta;
    const nextLocOnHand = locOnHand + delta;
    if (nextOnHand < -1e-9) throw new BadRequestException(`${line.item.sku} 调整后库存不能为负`);
    if (nextLocOnHand < -1e-9) throw new BadRequestException(`${line.item.sku} 库位调整后不能为负`);

    let nextAllocated = allocated;
    let nextInTransit = inTransit;
    if (input.releaseAllocated && input.type === "outbound") {
      nextAllocated = Math.max(0, allocated - line.qty);
    }
    if (input.reduceInTransit && input.type === "inbound") {
      nextInTransit = Math.max(0, inTransit - line.qty);
    }

    const lineUnitCost =
      line.unitCost != null
        ? unitCostOf(line.unitCost)
        : input.applyMovingAverage && input.type === "inbound"
          ? unitCostOf(line.price)
          : currentCost;

    if (input.applyMovingAverage && (input.type === "inbound" || (input.type === "outbound" && line.price > 0))) {
      const avgQty = input.type === "inbound" ? line.qty : -line.qty;
      const avgPrice = line.price > 0 ? line.price : currentCost;
      const nextCost = movingAverage(onHand, currentCost, avgQty, avgPrice);
      await tx.item.update({ where: { id: line.item.id }, data: { unitCost: nextCost } });
    }

    await tx.inventoryBalance.update({
      where: { id: balance.id },
      data: { onHand: nextOnHand, allocated: nextAllocated, inTransit: nextInTransit },
    });
    await tx.inventoryLocationBalance.update({
      where: { id: locBalance.id },
      data: { onHand: nextLocOnHand },
    });

    const stockLine = await tx.stockDocumentLine.create({
      data: {
        documentId: document.id,
        itemId: line.item.id,
        locationId: line.location.id,
        qty: line.qty,
        price: line.price,
        taxRate: line.taxRate,
        unitCost: lineUnitCost,
        orderLineId: line.orderLineId,
      },
    });

    await tx.inventoryTransaction.create({
      data: {
        documentId: document.id,
        itemId: line.item.id,
        warehouseId: input.warehouseId,
        locationId: line.location.id,
        qtyDelta: delta,
        onHandAfter: nextOnHand,
      },
    });

    if (input.demandSign) {
      await recordSalesDemand(tx, line.item.id, input.demandSign * line.qty);
    }

    posted.push({
      id: stockLine.id,
      itemId: line.item.id,
      sku: line.item.sku,
      name: line.item.name,
      qty: line.qty,
      qtyDelta: delta,
      onHandAfter: nextOnHand,
      locationId: line.location.id,
      locationCode: line.location.code,
      unitCost: lineUnitCost,
      price: line.price,
      taxRate: line.taxRate,
      orderLineId: line.orderLineId ?? null,
    });
  }

  return {
    id: document.id,
    docNo: document.docNo,
    type: document.type,
    source: document.source,
    sourceType: document.sourceType,
    sourceId: document.sourceId,
    warehouseId: input.warehouseId,
    note: input.note ?? null,
    createdAt: document.createdAt.toISOString(),
    lines: posted,
  };
}
