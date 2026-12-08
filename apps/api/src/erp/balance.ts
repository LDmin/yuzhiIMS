import { BadRequestException, NotFoundException } from "@nestjs/common";
import { Prisma } from "../generated/prisma/client";
import { num } from "../common/numbers";

export const DEFAULT_LOCATION_CODE = "DEFAULT";

/**
 * 锁住一仓库存结存。没有结存行时先补一行零库存。
 * @param tx 当前事务
 * @param warehouseId 仓库主键
 * @param itemId 物料主键
 * @returns 加锁后的结存
 */
export async function lockBalance(tx: Prisma.TransactionClient, warehouseId: string, itemId: string) {
  const balance = await tx.inventoryBalance.upsert({
    where: { warehouseId_itemId: { warehouseId, itemId } },
    create: { warehouseId, itemId },
    update: {},
  });
  await tx.$queryRaw`SELECT id FROM inventory_balances WHERE id = ${balance.id} FOR UPDATE`;
  return tx.inventoryBalance.findUniqueOrThrow({ where: { id: balance.id } });
}

/**
 * 确保仓库有 DEFAULT 库位并返回（可按 code 解析）。
 */
export async function ensureDefaultLocation(tx: Prisma.TransactionClient, warehouseId: string) {
  const existing = await tx.warehouseLocation.findUnique({
    where: { warehouseId_code: { warehouseId, code: DEFAULT_LOCATION_CODE } },
  });
  if (existing) return existing;
  return tx.warehouseLocation.create({
    data: {
      warehouseId,
      code: DEFAULT_LOCATION_CODE,
      kind: "floor_pallet",
      x: 0,
      y: 0,
      width: 40,
      height: 40,
    },
  });
}

/**
 * 解析库位：优先 locationId，其次 locationCode，否则 DEFAULT。
 */
export async function resolveLocation(
  tx: Prisma.TransactionClient,
  warehouseId: string,
  input?: { locationId?: string; locationCode?: string },
) {
  if (input?.locationId) {
    const location = await tx.warehouseLocation.findFirst({
      where: { id: input.locationId, warehouseId },
    });
    if (!location) throw new NotFoundException("库位不存在或不属于该仓库");
    return location;
  }
  if (input?.locationCode) {
    const location = await tx.warehouseLocation.findUnique({
      where: { warehouseId_code: { warehouseId, code: input.locationCode.trim() } },
    });
    if (!location) throw new NotFoundException(`库位不存在：${input.locationCode}`);
    return location;
  }
  return ensureDefaultLocation(tx, warehouseId);
}

/**
 * 锁住库位现存；没有行时补零。
 */
export async function lockLocationBalance(
  tx: Prisma.TransactionClient,
  warehouseId: string,
  locationId: string,
  itemId: string,
) {
  const balance = await tx.inventoryLocationBalance.upsert({
    where: { locationId_itemId: { locationId, itemId } },
    create: { warehouseId, locationId, itemId },
    update: {},
  });
  await tx.$queryRaw`SELECT id FROM inventory_location_balances WHERE id = ${balance.id} FOR UPDATE`;
  return tx.inventoryLocationBalance.findUniqueOrThrow({ where: { id: balance.id } });
}

/**
 * 读取结存上的三个数量。
 * @param balance 结存行
 * @returns 现存、占用和在途
 */
export function balanceQty(balance: { onHand: Prisma.Decimal | number; allocated: Prisma.Decimal | number; inTransit: Prisma.Decimal | number }) {
  return { onHand: num(balance.onHand), allocated: num(balance.allocated), inTransit: num(balance.inTransit) };
}

/**
 * 出库时校验库位现存。
 */
export function assertLocationQty(sku: string, onHand: number, qty: number) {
  if (qty > onHand + 1e-9) {
    throw new BadRequestException(`${sku} 库位现存不足，现有 ${onHand}，请求 ${qty}`);
  }
}
