import { PrismaService } from "../prisma/prisma.module";

const dayMs = 24 * 60 * 60 * 1000;

/**
 * 按规则列出需求突变、连续零需求、调整过多或预测误差变大的物料。
 * @param prisma 数据库客户端
 * @returns 例外清单，不修改库存或计划
 */
export async function listExceptions(prisma: PrismaService, companyId: string) {
  const since = new Date(Date.now() - 30 * dayMs);
  const items = await prisma.item.findMany({
    where: { companyId },
    orderBy: { sku: "asc" },
    include: {
      demands: { orderBy: { periodStart: "asc" } },
      snapshots: { orderBy: { createdAt: "desc" }, take: 2 },
      txns: {
        where: { createdAt: { gte: since }, document: { type: "adjust" } },
        select: { id: true },
      },
    },
  });
  const rows = [];
  for (const item of items) {
    const reasons: string[] = [];
    const usable = item.demands.filter((row) => !row.stockoutFlag && !row.oneTimeFlag);
    if (usable.length >= 4) {
      const latest = Number(usable[usable.length - 1].actualDemand);
      const prior = usable.slice(0, -1).map((row) => Number(row.actualDemand));
      const average = prior.reduce((sum, value) => sum + value, 0) / prior.length;
      if (average > 0 && latest >= average * 2) reasons.push("最近一期需求达到此前均值的两倍");
    }
    const tail = usable.slice(-3);
    if (tail.length === 3 && tail.every((row) => Number(row.actualDemand) === 0)) reasons.push("最近三期需求为 0");
    if (item.txns.length >= 3) reasons.push(`近 30 天有 ${item.txns.length} 笔库存调整`);
    const [latestSnap, previousSnap] = item.snapshots;
    if (latestSnap && previousSnap) {
      const latestSigma = Number(latestSnap.sigma);
      const previousSigma = Number(previousSnap.sigma);
      if (previousSigma > 0 && latestSigma >= previousSigma * 1.5) reasons.push("最近一次预测误差标准差比上一次高出 50%");
    }
    if (reasons.length) rows.push({ sku: item.sku, name: item.name, reasons });
  }
  return { count: rows.length, items: rows.slice(0, 30) };
}

/**
 * 找出缺少供应商、有效需求不足、预测过期或名称重复的物料。
 * @param prisma 数据库客户端
 * @returns 分类后的问题清单，不修改物料
 */
export async function auditMasterData(prisma: PrismaService, companyId: string) {
  const staleBefore = new Date(Date.now() - 30 * dayMs);
  const items = await prisma.item.findMany({
    where: { companyId },
    orderBy: { sku: "asc" },
    include: {
      suppliers: { select: { id: true } },
      demands: { select: { stockoutFlag: true, oneTimeFlag: true } },
      snapshots: { orderBy: { createdAt: "desc" }, take: 1 },
    },
  });
  const noSupplier = [];
  const littleDemand = [];
  const staleForecast = [];
  const byName = new Map<string, { sku: string; name: string }[]>();
  for (const item of items) {
    const brief = { sku: item.sku, name: item.name };
    if (!item.suppliers.length) noSupplier.push(brief);
    const usable = item.demands.filter((row) => !row.stockoutFlag && !row.oneTimeFlag).length;
    if (usable < 2) littleDemand.push({ ...brief, usablePeriods: usable });
    const snapshot = item.snapshots[0];
    if (!snapshot || snapshot.createdAt < staleBefore) {
      staleForecast.push({ ...brief, lastRunAt: snapshot?.createdAt.toISOString() ?? null });
    }
    const key = item.name.replace(/\s+/g, "").toLowerCase();
    byName.set(key, [...(byName.get(key) ?? []), brief]);
  }
  return {
    noSupplier: noSupplier.slice(0, 20),
    littleDemand: littleDemand.slice(0, 20),
    staleForecast: staleForecast.slice(0, 20),
    duplicateNames: [...byName.values()].filter((group) => group.length > 1).slice(0, 20),
  };
}
