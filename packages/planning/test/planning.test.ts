import { describe, expect, it } from "vitest";
import { isToolAllowed, toolsFor } from "../../shared/src/index";
import {
  addPeriods,
  adjustedServiceLevel,
  carryingCostPerUnit,
  compensateLag,
  deseasonalize,
  economicOrderQuantity,
  exponentialWeightTable,
  forecastError,
  forecastErrorSigma,
  lastPeriodForecasts,
  linearRegression,
  movingAverageForecasts,
  normsInv,
  orderCostPerLine,
  planItem,
  projectLevel,
  reorderPoint,
  safetyStock,
  seasonKey,
  smoothTrend,
  weightedMovingAverageForecasts,
} from "../src/index";

describe("讲稿例题", () => {
  it("上期法使用上一期需求，误差按 (预测-实际)/实际", () => {
    const forecasts = lastPeriodForecasts([270, 235, 286, 301]);
    expect(forecasts).toEqual([null, 270, 235, 286]);
    expect(forecastError(270, 235)).toBeCloseTo(0.1489, 3);
    expect(forecastError(235, 286)).toBeCloseTo(-0.1783, 3);
    expect(forecastError(286, 301)).toBeCloseTo(-0.0498, 3);
  });

  it("三期移动平均得到第 4 周 263.67、第 6 周 285.67", () => {
    const forecasts = movingAverageForecasts([270, 235, 286, 270, 301, 295], 3);
    expect(forecasts[3]).toBeCloseTo((270 + 235 + 286) / 3, 5);
    expect(forecasts[5]).toBeCloseTo((286 + 270 + 301) / 3, 5);
    expect(forecastError(264, 270)).toBeCloseTo(-0.0222, 3);
    expect(forecastError(286, 295)).toBeCloseTo(-0.0305, 3);
  });

  it("加权移动平均按 0.2、0.3、0.5 让最近一期权重最高", () => {
    const forecasts = weightedMovingAverageForecasts([270, 235, 286, 270, 301, 295], [0.2, 0.3, 0.5]);
    expect(forecasts[3]).toBeCloseTo(267.5, 4);
    expect(forecasts[4]).toBeCloseTo(267.8, 4);
    expect(forecasts[5]).toBeCloseTo(288.7, 4);
    expect(forecastError(268, 270)).toBeCloseTo(-0.0074, 3);
    expect(forecastError(268, 301)).toBeCloseTo(-0.1096, 3);
    expect(forecastError(289, 295)).toBeCloseTo(-0.0203, 3);
  });

  it("指数平滑权重从 20% 衰减，回看 20 期后累计约 99.08%", () => {
    const table = exponentialWeightTable(0.2, 20);
    expect(table[0].weight).toBeCloseTo(0.2, 10);
    expect(table[1].weight).toBeCloseTo(0.16, 10);
    expect(table[2].weight).toBeCloseTo(0.128, 10);
    expect(table[20].weight).toBeCloseTo(0.00230584301, 8);
    expect(table[20].cumulative).toBeCloseTo(0.99077662796, 6);
  });

  it("油价回归得到斜率 -10、截距 140，油价 4 时预测 100", () => {
    const fitted = linearRegression([4, 5, 6], [100, 90, 80]);
    expect(fitted.b).toBeCloseTo(-10, 6);
    expect(fitted.a).toBeCloseTo(140, 6);
    expect(fitted.a + fitted.b * 4).toBeCloseTo(100, 6);
  });

  it("去掉季节后 1 到 3 月的底层需求都是 100", () => {
    expect(deseasonalize(80, 0.8)).toBeCloseTo(100, 6);
    expect(deseasonalize(100, 1)).toBeCloseTo(100, 6);
    expect(deseasonalize(120, 1.2)).toBeCloseTo(100, 6);
    expect(700 * 0.907).toBeCloseTo(634.9, 1);
  });

  it("趋势平滑为 6.8，滞后补偿 108 + 7/0.6 四舍五入为 120", () => {
    expect(smoothTrend(0.6, 8, 5)).toBeCloseTo(6.8, 6);
    expect(compensateLag(108, 7, 0.6)).toBeCloseTo(108 + 7 / 0.6, 6);
    expect(Math.round(compensateLag(108, 7, 0.6))).toBe(120);
    expect(projectLevel(110, 4, 3)).toBe(118);
  });

  it("99.5% 服务系数约为 2.576，订货周期过长时服务系数降到 0", () => {
    expect(normsInv(0.995)).toBeCloseTo(2.575829, 3);
    expect(normsInv(0.5)).toBeCloseTo(0, 6);
    expect(adjustedServiceLevel(0.995, 14, 14)).toBeCloseTo(0.995, 4);
    expect(adjustedServiceLevel(0.8, 7, 70)).toBe(0.5);
  });

  it("安全库存、再订货点和 EOQ 按讲稿公式计算", () => {
    const stock = safetyStock(2.576, 10, 14, 7);
    expect(stock).toBeCloseTo(2.576 * 10 * Math.sqrt(2), 6);
    expect(reorderPoint(100, stock)).toBeCloseTo(100 + stock, 6);
    expect(forecastErrorSigma([10, 12], [7, 8])).toBeCloseTo(Math.sqrt((9 + 16) / 1), 6);
    expect(carryingCostPerUnit(10, 0.2)).toBe(2);
    expect(orderCostPerLine(500, 300, 16)).toBe(50);
    expect(economicOrderQuantity(10000, 50, 2)).toBeCloseTo(Math.sqrt(500000), 6);
    expect(Math.round(economicOrderQuantity(10000, 50, 2))).toBe(707);
  });

  it("八步法把季节销量还原成平稳需求，并用覆盖的年需求计算 EOQ", () => {
    const result = planItem({
      history: [
        { periodStart: "2026-01-01", demand: 80 },
        { periodStart: "2026-02-01", demand: 100 },
        { periodStart: "2026-03-01", demand: 120 },
      ],
      horizon: 2,
      interval: "month",
      method: "eight_step",
      alpha: 0.2,
      beta: 0.6,
      movingWindow: 3,
      seasonal: { 1: 0.8, 2: 1, 3: 1.2 },
      events: {},
      serviceLevel: 0.995,
      leadTimeDays: 30,
      orderCycleDays: 30,
      orderCost: 50,
      unitCost: 10,
      carryingCostRate: 0.2,
      annualDemandOverride: 10000,
    });
    expect(result.points.slice(0, 3).map((row) => row.n)).toEqual([100, 100, 100]);
    expect(result.points[0].f).toBeCloseTo(80, 6);
    expect(result.points[1].f).toBeCloseTo(100, 6);
    expect(result.points[2].f).toBeCloseTo(120, 6);
    expect(result.eoq).toBeCloseTo(707.106781, 3);
    expect(result.z).toBeCloseTo(2.575829, 3);
    expect(result.asl).toBeCloseTo(0.995, 4);
    expect(result.points.filter((row) => row.isFuture)).toHaveLength(2);
  });

  it("周期序号和前台工具权限", () => {
    expect(seasonKey("2026-01-01", "month")).toBe(1);
    expect(seasonKey("2026-03-01", "month")).toBe(3);
    expect(seasonKey("2026-01-05", "week")).toBe(2);
    expect(addPeriods("2026-01-05", 1, "week")).toBe("2026-01-12");
    expect(isToolAllowed("portal", "viewer", "create_outbound")).toBe(false);
    expect(isToolAllowed("admin", "viewer", "create_inbound")).toBe(true);
    expect(isToolAllowed("admin", "viewer", "adjust_stock")).toBe(true);
    expect(isToolAllowed("portal", "viewer", "get_stock")).toBe(true);
    expect(isToolAllowed("portal", "viewer", "explain_planning")).toBe(true);
    expect(isToolAllowed("portal", "viewer", "create_download")).toBe(true);
    expect(isToolAllowed("portal", "viewer", "post_stock_batch")).toBe(false);
    expect(isToolAllowed("admin", "viewer", "post_stock_batch")).toBe(true);
    expect(isToolAllowed("portal", "viewer", "list_exceptions")).toBe(true);
    expect(isToolAllowed("portal", "viewer", "simulate_plan")).toBe(true);
    expect(isToolAllowed("admin", "viewer", "audit_master_data")).toBe(true);
    expect(isToolAllowed("portal", "viewer", "create_inbound")).toBe(false);
    expect(isToolAllowed("admin", "super_admin", "adjust_stock")).toBe(false);
  });

  it("公司权限裁剪 AI 写工具：采购员不能出入库", () => {
    const purchaser = { canPurchase: true, canInbound: false, canOutbound: false, canAdjust: false };
    expect(isToolAllowed("admin", "viewer", "create_purchase_draft", purchaser)).toBe(true);
    expect(isToolAllowed("admin", "viewer", "create_inbound", purchaser)).toBe(false);
    expect(isToolAllowed("admin", "viewer", "create_outbound", purchaser)).toBe(false);
    expect(isToolAllowed("admin", "viewer", "adjust_stock", purchaser)).toBe(false);
    expect(isToolAllowed("admin", "viewer", "post_stock_batch", purchaser)).toBe(false);
    expect(isToolAllowed("admin", "viewer", "get_stock", purchaser)).toBe(true);

    const stockClerk = { canInbound: true, canOutbound: true, canAdjust: false, canPurchase: false };
    const names = toolsFor("admin", "viewer", stockClerk);
    expect(names).toContain("create_inbound");
    expect(names).toContain("create_outbound");
    expect(names).toContain("post_stock_batch");
    expect(names).not.toContain("adjust_stock");
    expect(names).not.toContain("create_purchase_draft");
  });
});
