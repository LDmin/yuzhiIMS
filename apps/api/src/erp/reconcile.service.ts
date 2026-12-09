import { Injectable, NotFoundException } from "@nestjs/common";
import { assertTenantWarehouse, requireCompanyId, warehouseWhere, type TenantScope } from "../company/tenant";
import { num } from "../common/numbers";
import { PrismaService } from "../prisma/prisma.module";

export interface ReconcileMismatch {
  warehouseId: string;
  warehouseCode: string;
  itemId: string;
  sku: string;
  name: string;
  warehouseOnHand: number;
  locationOnHand: number;
  transactionOnHand: number;
  locationGap: number;
  transactionGap: number;
}

/**
 * 仓级结存、库位结存与流水合计的事后核对。
 */
@Injectable()
export class ReconcileService {
  /**
   * 注入数据库客户端。
   * @param prisma 数据库客户端
   */
  constructor(private readonly prisma: PrismaService) {}

  /**
   * 找出仓级现存与库位合计、流水合计不一致的物料。
   * @param warehouseId 只核一个仓库；缺省本公司全部授权仓
   * @param scope 租户范围
   * @returns 差异行和已核对行数
   */
  async balances(warehouseId?: string, scope?: TenantScope) {
    requireCompanyId(scope);
    const warehouses = await this.prisma.warehouse.findMany({ where: warehouseWhere(scope) });
    if (warehouseId) {
      const target = warehouses.find((row) => row.id === warehouseId);
      if (!target) {
        const missing = await this.prisma.warehouse.findUnique({ where: { id: warehouseId } });
        if (!missing) throw new NotFoundException("仓库不存在");
        assertTenantWarehouse(scope, missing);
      }
    }
    const warehouseIds = warehouseId ? [warehouseId] : warehouses.map((row) => row.id);
    if (!warehouseIds.length) return { checked: 0, mismatches: [] as ReconcileMismatch[] };

    const where = { warehouseId: { in: warehouseIds } };
    const [balances, locations, transactions, items] = await Promise.all([
      this.prisma.inventoryBalance.findMany({ where }),
      this.prisma.inventoryLocationBalance.groupBy({
        by: ["warehouseId", "itemId"],
        where,
        _sum: { onHand: true },
      }),
      this.prisma.inventoryTransaction.groupBy({
        by: ["warehouseId", "itemId"],
        where,
        _sum: { qtyDelta: true },
      }),
      this.prisma.item.findMany({
        where: { companyId: requireCompanyId(scope) },
        select: { id: true, sku: true, name: true },
      }),
    ]);

    const warehouseById = new Map(warehouses.map((row) => [row.id, row]));
    const itemById = new Map(items.map((row) => [row.id, row]));
    const locationSum = new Map(locations.map((row) => [`${row.warehouseId}:${row.itemId}`, num(row._sum.onHand)]));
    const txnSum = new Map(transactions.map((row) => [`${row.warehouseId}:${row.itemId}`, num(row._sum.qtyDelta)]));

    const keys = new Set<string>();
    for (const row of balances) keys.add(`${row.warehouseId}:${row.itemId}`);
    for (const row of locations) keys.add(`${row.warehouseId}:${row.itemId}`);
    for (const row of transactions) keys.add(`${row.warehouseId}:${row.itemId}`);

    const balanceOnHand = new Map(balances.map((row) => [`${row.warehouseId}:${row.itemId}`, num(row.onHand)]));
    const mismatches: ReconcileMismatch[] = [];
    for (const key of keys) {
      const [rowWarehouseId, itemId] = key.split(":");
      const warehouseOnHand = balanceOnHand.get(key) ?? 0;
      const locationOnHand = locationSum.get(key) ?? 0;
      const transactionOnHand = txnSum.get(key) ?? 0;
      const locationGap = warehouseOnHand - locationOnHand;
      const transactionGap = warehouseOnHand - transactionOnHand;
      // 期初结存不一定有流水，只把仓级与库位合计不一致视为差异。
      if (Math.abs(locationGap) <= 1e-6) continue;
      const item = itemById.get(itemId);
      const warehouse = warehouseById.get(rowWarehouseId);
      mismatches.push({
        warehouseId: rowWarehouseId,
        warehouseCode: warehouse?.code ?? "",
        itemId,
        sku: item?.sku ?? "",
        name: item?.name ?? "",
        warehouseOnHand,
        locationOnHand,
        transactionOnHand,
        locationGap,
        transactionGap,
      });
    }
    mismatches.sort((a, b) => a.sku.localeCompare(b.sku) || a.warehouseCode.localeCompare(b.warehouseCode));
    return { checked: keys.size, mismatches };
  }
}
