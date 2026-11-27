import { BadRequestException, Injectable, NotFoundException } from "@nestjs/common";
import { planItem, type PlanningInput } from "@yuzhi/planning";
import { dec } from "../common/numbers";
import { ItemsService } from "../items/items.service";
import { PrismaService } from "../prisma/prisma.module";

@Injectable()
export class PlanningService {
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
   * 重算一条物料的预测和补货参数，并写入预测运行与计划快照。
   * 缺货期和一次性需求不进入预测样本。
   * @param itemId 物料主键
   * @returns 重算后的物料详情
   */
  async run(itemId: string) {
    const item = await this.prisma.item.findUnique({
      where: { id: itemId },
      include: {
        policy: true,
        demands: { orderBy: { periodStart: "asc" } },
        events: true,
        groups: { include: { group: { include: { seasonal: true } } } },
      },
    });
    if (!item?.policy) throw new NotFoundException("物料或计划策略不存在");
    const history = item.demands
      .filter((row) => !row.stockoutFlag && !row.oneTimeFlag)
      .map((row) => ({
        periodStart: row.periodStart.toISOString().slice(0, 10),
        demand: Number(row.actualDemand),
        covariate: row.covariate == null ? null : Number(row.covariate),
      }));
    if (history.length < 2) throw new BadRequestException("至少需要两期未被标记为缺货或一次性订单的需求");

    const seasonalGroup = item.groups.find((member) => member.group.type === "seasonal");
    const seasonal: Record<number, number> = {};
    for (const row of seasonalGroup?.group.seasonal ?? []) seasonal[row.seasonKey] = Number(row.indexValue);
    const events: Record<string, number> = {};
    for (const row of item.events) events[row.periodStart.toISOString().slice(0, 10)] = Number(row.indexValue);

    const input: PlanningInput = {
      history,
      horizon: 8,
      interval: item.policy.forecastInterval,
      method: item.policy.forecastMethod,
      alpha: Number(item.policy.alpha),
      beta: Number(item.policy.beta),
      movingWindow: item.policy.movingWindow,
      seasonal,
      events,
      serviceLevel: Number(item.policy.serviceLevel),
      leadTimeDays: item.policy.leadTimeDays,
      orderCycleDays: item.policy.orderCycleDays,
      orderCost: Number(item.policy.orderCost),
      unitCost: Number(item.unitCost),
      carryingCostRate: Number(item.policy.carryingCostRate),
      annualDemandOverride:
        item.policy.annualDemandOverride == null ? null : Number(item.policy.annualDemandOverride),
    };
    const result = planItem(input);
    await this.prisma.forecastRun.create({
      data: {
        itemId: item.id,
        method: item.policy.forecastMethod,
        points: {
          create: result.points.map((row) => ({
            periodStart: new Date(`${row.periodStart}T00:00:00.000Z`),
            isFuture: row.isFuture,
            actualD: dec(row.actualD),
            n: dec(row.n),
            b: dec(row.b),
            g: dec(row.g),
            t: dec(row.t),
            a: dec(row.a),
            s: row.s,
            e: row.e,
            f: dec(row.f),
            errorPct: dec(row.errorPct),
          })),
        },
        snapshot: {
          create: {
            itemId: item.id,
            sigma: result.sigma,
            serviceLevel: result.serviceLevel,
            asl: result.asl,
            z: result.z,
            safetyStock: result.safetyStock,
            leadTimeDemand: result.leadTimeDemand,
            reorderPoint: result.reorderPoint,
            annualDemand: result.annualDemand,
            orderCost: result.orderCost,
            carryingCost: result.carryingCost,
            eoq: result.eoq,
          },
        },
      },
    });
    return this.items.get(item.id);
  }

  /**
   * 按物料逐条重算全部计划。
   * @returns 成功重算的物料数
   */
  async runAll() {
    const items = await this.prisma.item.findMany({ select: { id: true } });
    const done = [];
    for (const item of items) done.push(await this.run(item.id));
    return { count: done.length };
  }
}
