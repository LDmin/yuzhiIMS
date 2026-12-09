import { BadRequestException, Injectable, NotFoundException } from "@nestjs/common";
import { planItem, type PlanningInput } from "@yuzhi/planning";
import { FORECAST_METHOD_LABEL, FORECAST_METHODS, type ForecastMethod } from "@yuzhi/shared";
import { assertTenantCompany, companyWhere, requireCompanyId, type TenantScope } from "../company/tenant";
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
   * @param scope 租户范围
   * @returns 重算后的物料详情
   */
  async run(itemId: string, scope?: TenantScope) {
    const { item, input } = await this.loadInput(itemId, scope);
    const result = planItem(input);
    await this.prisma.forecastRun.create({
      data: {
        itemId: item.id,
        method: input.method,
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
    return this.items.get(item.id, scope);
  }

  /**
   * 按物料逐条重算全部计划。
   * @param scope 租户范围
   * @returns 成功重算的物料数
   */
  async runAll(scope?: TenantScope) {
    const items = await this.prisma.item.findMany({ where: companyWhere(scope), select: { id: true } });
    const done = [];
    for (const item of items) done.push(await this.run(item.id, scope));
    return { count: done.length };
  }

  /**
   * 按假设重算一条物料，不写入预测和快照。
   * @param sku 物料编码
   * @param options 提前期天数，以及相对历史需求的倍数
   * @param scope 租户范围
   * @returns 当前快照和试算结果
   */
  async simulate(sku: string, options: { leadTimeDays?: number; demandFactor?: number }, scope?: TenantScope) {
    const companyId = requireCompanyId(scope);
    const found = await this.prisma.item.findUnique({
      where: { companyId_sku: { companyId, sku } },
      select: { id: true },
    });
    if (!found) throw new NotFoundException(`物料不存在：${sku}`);
    const { item, input } = await this.loadInput(found.id, scope);
    const leadTimeDays = options.leadTimeDays ?? input.leadTimeDays;
    const demandFactor = options.demandFactor ?? 1;
    if (!Number.isInteger(leadTimeDays) || leadTimeDays <= 0) throw new BadRequestException("提前期必须是大于 0 的整数天");
    if (!Number.isFinite(demandFactor) || demandFactor <= 0 || demandFactor > 5) {
      throw new BadRequestException("需求倍数必须大于 0 且不超过 5");
    }
    const result = planItem({
      ...input,
      leadTimeDays,
      history: input.history.map((row) => ({ ...row, demand: row.demand * demandFactor })),
    });
    const snapshot = await this.prisma.planningSnapshot.findFirst({
      where: { itemId: item.id },
      orderBy: { createdAt: "desc" },
    });
    return {
      sku: item.sku,
      name: item.name,
      saved: false,
      assumptions: { leadTimeDays, demandFactor },
      current: snapshot
        ? {
            safetyStock: round2(Number(snapshot.safetyStock)),
            leadTimeDemand: round2(Number(snapshot.leadTimeDemand)),
            reorderPoint: round2(Number(snapshot.reorderPoint)),
            eoq: round2(Number(snapshot.eoq)),
          }
        : null,
      simulated: {
        safetyStock: round2(result.safetyStock),
        leadTimeDemand: round2(result.leadTimeDemand),
        reorderPoint: round2(result.reorderPoint),
        eoq: round2(result.eoq),
      },
    };
  }

  /**
   * 用同一份历史比较六种预测方法的误差，并给出是否更换的建议。
   * 只有误差低于移动平均的方法才会被建议采用。
   * @param sku 物料编码
   * @param scope 租户范围
   * @returns 各方法误差和是否建议更换
   */
  async compareMethods(sku: string, scope?: TenantScope) {
    const companyId = requireCompanyId(scope);
    const found = await this.prisma.item.findUnique({
      where: { companyId_sku: { companyId, sku } },
      select: { id: true },
    });
    if (!found) throw new NotFoundException(`物料不存在：${sku}`);
    const { item, input } = await this.loadInput(found.id, scope);
    const methods = FORECAST_METHODS.map((method) => {
      const result = planItem({ ...input, method });
      return {
        method,
        label: FORECAST_METHOD_LABEL[method],
        sigma: round2(result.sigma),
        safetyStock: round2(result.safetyStock),
        reorderPoint: round2(result.reorderPoint),
        eoq: round2(result.eoq),
      };
    });
    const moving = methods.find((row) => row.method === "moving_average") ?? methods[0];
    const better = methods
      .filter((row) => row.sigma < moving.sigma)
      .sort((left, right) => left.sigma - right.sigma);
    const recommended = better[0] ?? moving;
    const current = input.method as ForecastMethod;
    return {
      sku: item.sku,
      name: item.name,
      saved: false,
      currentMethod: current,
      currentLabel: FORECAST_METHOD_LABEL[current],
      recommendedMethod: recommended.method,
      recommendedLabel: recommended.label,
      shouldChange: recommended.method !== current,
      reason:
        recommended.method === current
          ? `建议保持${FORECAST_METHOD_LABEL[current]}。是否更换请在物料页决定。`
          : `${recommended.label}的历史误差低于移动平均，可以考虑从${FORECAST_METHOD_LABEL[current]}换过去。是否更换请在物料页决定。`,
      methods,
    };
  }

  /**
   * 读取一条物料的计划输入。缺货期和一次性需求不进入样本。
   * @param itemId 物料主键
   * @param scope 租户范围
   * @returns 物料和计划输入
   */
  private async loadInput(itemId: string, scope?: TenantScope) {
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
    assertTenantCompany(scope, item.companyId);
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
    return { item, input };
  }
}

/**
 * 保留两位小数，方便写进工具结果。
 * @param value 原始数值
 * @returns 四舍五入后的数
 */
function round2(value: number) {
  return Math.round(value * 100) / 100;
}
