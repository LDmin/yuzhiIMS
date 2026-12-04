import { Prisma } from "../generated/prisma/client";
import { num } from "../common/numbers";
import { periodStart } from "./dates";

/**
 * 把销售出库或销售退货累进当期需求。已标记缺货或一次性的期间保持原值。
 * @param tx 当前事务
 * @param itemId 物料主键
 * @param qtyDelta 出库为正，退货为负
 * @param at 业务时间
 */
export async function recordSalesDemand(tx: Prisma.TransactionClient, itemId: string, qtyDelta: number, at = new Date()) {
  if (!qtyDelta) return;
  const policy = await tx.planningPolicy.findUnique({ where: { itemId } });
  if (!policy) return;
  const start = periodStart(at, policy.forecastInterval);
  const existing = await tx.demandPeriod.findUnique({
    where: { itemId_periodStart: { itemId, periodStart: start } },
  });
  if (existing?.stockoutFlag || existing?.oneTimeFlag) return;
  if (!existing) {
    if (qtyDelta < 0) return;
    await tx.demandPeriod.create({
      data: { itemId, periodStart: start, actualDemand: qtyDelta, salesQty: qtyDelta },
    });
    return;
  }
  await tx.demandPeriod.update({
    where: { id: existing.id },
    data: {
      actualDemand: Math.max(0, num(existing.actualDemand) + qtyDelta),
      salesQty: Math.max(0, num(existing.salesQty) + qtyDelta),
    },
  });
}
