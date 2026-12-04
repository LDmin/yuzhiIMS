import { Prisma } from "../generated/prisma/client";
import { num } from "../common/numbers";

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
 * 读取结存上的三个数量。
 * @param balance 结存行
 * @returns 现存、占用和在途
 */
export function balanceQty(balance: { onHand: Prisma.Decimal | number; allocated: Prisma.Decimal | number; inTransit: Prisma.Decimal | number }) {
  return { onHand: num(balance.onHand), allocated: num(balance.allocated), inTransit: num(balance.inTransit) };
}
