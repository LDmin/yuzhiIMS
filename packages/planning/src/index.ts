export type ForecastMethod =
  | "last_period"
  | "moving_average"
  | "weighted_moving_average"
  | "exponential_smoothing"
  | "regression"
  | "eight_step";

export type ForecastInterval = "week" | "month";

export interface HistoryPoint {
  periodStart: string;
  demand: number;
  covariate?: number | null;
}

export interface ForecastPoint {
  periodStart: string;
  isFuture: boolean;
  actualD: number | null;
  n: number | null;
  b: number | null;
  g: number | null;
  t: number | null;
  a: number | null;
  s: number;
  e: number;
  f: number | null;
  errorPct: number | null;
}

export interface PlanningInput {
  history: HistoryPoint[];
  horizon: number;
  interval: ForecastInterval;
  method: ForecastMethod;
  alpha: number;
  beta: number;
  movingWindow: number;
  weights?: number[];
  seasonal: Record<number, number>;
  events: Record<string, number>;
  serviceLevel: number;
  leadTimeDays: number;
  orderCycleDays: number;
  orderCost: number;
  unitCost: number;
  carryingCostRate: number;
  annualDemandOverride?: number | null;
}

export interface PlanningResult {
  points: ForecastPoint[];
  sigma: number;
  serviceLevel: number;
  asl: number;
  z: number;
  safetyStock: number;
  leadTimeDemand: number;
  reorderPoint: number;
  annualDemand: number;
  orderCost: number;
  carryingCost: number;
  eoq: number;
}

/**
 * 计算预测误差：(预测 − 实际) / 实际。实际为 0 时返回 0。
 * @param forecast 预测销量
 * @param actual 实际销量
 * @returns 带符号的相对误差
 */
export function forecastError(forecast: number, actual: number): number {
  if (actual === 0) return 0;
  return (forecast - actual) / actual;
}

/**
 * 上期法：每一期的预测等于上一期实际需求，第一期没有预测。
 * @param demands 按时间顺序排列的实际需求
 * @returns 与需求等长的预测序列，首项为 null
 */
export function lastPeriodForecasts(demands: number[]): Array<number | null> {
  return demands.map((_, index) => (index === 0 ? null : demands[index - 1]));
}

/**
 * 简单移动平均。窗口未满的期没有预测。
 * @param demands 按时间顺序排列的实际需求
 * @param window 参与平均的期数
 * @returns 与需求等长的预测序列
 */
export function movingAverageForecasts(demands: number[], window: number): Array<number | null> {
  return demands.map((_, index) => {
    if (index < window || window <= 0) return null;
    let sum = 0;
    for (let cursor = index - window; cursor < index; cursor += 1) sum += demands[cursor];
    return sum / window;
  });
}

/**
 * 加权移动平均。`weights[0]` 对应窗口里最早一期，最后一项对应最近一期。
 * @param demands 按时间顺序排列的实际需求
 * @param weights 各期权重，按原值相乘求和，调用方需保证总和为 1
 * @returns 与需求等长的预测序列
 */
export function weightedMovingAverageForecasts(
  demands: number[],
  weights: number[],
): Array<number | null> {
  const width = weights.length;
  return demands.map((_, index) => {
    if (index < width || width === 0) return null;
    let sum = 0;
    for (let offset = 0; offset < width; offset += 1) {
      sum += weights[offset] * demands[index - width + offset];
    }
    return sum;
  });
}

/**
 * 指数平滑在回看 k 期上的权重：α(1 − α)^k。
 * @param alpha 平滑系数，即最近一期的权重
 * @param periodsBack 回看期数，0 表示最近一期
 * @returns 该期权重
 */
export function exponentialWeight(alpha: number, periodsBack: number): number {
  return alpha * (1 - alpha) ** periodsBack;
}

/**
 * 列出指数平滑从最近一期到指定回看期的权重，以及从最近一期起的累计权重。
 * @param alpha 平滑系数
 * @param periods 最远回看期数
 * @returns 每期的权重和累计权重
 */
export function exponentialWeightTable(alpha: number, periods: number) {
  let cumulative = 0;
  const rows: Array<{ periodsBack: number; weight: number; cumulative: number }> = [];
  for (let periodsBack = 0; periodsBack <= periods; periodsBack += 1) {
    const weight = exponentialWeight(alpha, periodsBack);
    cumulative += weight;
    rows.push({ periodsBack, weight, cumulative });
  }
  return rows;
}

/**
 * 指数平滑预测。上一期平滑值作为本期预测，首期需求作为初始水平。
 * @param demands 按时间顺序排列的实际需求
 * @param alpha 平滑系数
 * @returns 与需求等长的预测序列，首项为 null
 */
export function exponentialSmoothingForecasts(demands: number[], alpha: number): Array<number | null> {
  const forecasts: Array<number | null> = demands.map(() => null);
  if (demands.length === 0) return forecasts;
  let next = demands[0];
  for (let index = 1; index < demands.length; index += 1) {
    forecasts[index] = next;
    next = alpha * demands[index] + (1 - alpha) * next;
  }
  return forecasts;
}

/**
 * 拟合一元线性回归 Y = a + bX。
 * @param xs 自变量
 * @param ys 因变量，长度须与 xs 相同
 * @returns 截距 a 与斜率 b；样本为空或两边长度不一致时都返回 0
 */
export function linearRegression(xs: number[], ys: number[]): { a: number; b: number } {
  const count = xs.length;
  if (count === 0 || count !== ys.length) return { a: 0, b: 0 };
  const meanX = xs.reduce((sum, value) => sum + value, 0) / count;
  const meanY = ys.reduce((sum, value) => sum + value, 0) / count;
  let numerator = 0;
  let denominator = 0;
  for (let index = 0; index < count; index += 1) {
    numerator += (xs[index] - meanX) * (ys[index] - meanY);
    denominator += (xs[index] - meanX) ** 2;
  }
  const slope = denominator === 0 ? 0 : numerator / denominator;
  return { a: meanY - slope * meanX, b: slope };
}

/**
 * 季节指数：该季节位置的平均需求 / 整个周期的平均需求。
 * @param periodAverage 同一季节位置的平均需求
 * @param cycleAverage 整个周期的平均需求
 * @returns 季节指数；分母为 0 时返回 1
 */
export function seasonalIndex(periodAverage: number, cycleAverage: number): number {
  if (cycleAverage === 0) return 1;
  return periodAverage / cycleAverage;
}

/**
 * 去掉季节和事件影响，得到底层需求 N = D / (S × E)。
 * @param demand 实际需求
 * @param seasonal 季节指数
 * @param event 事件指数，默认 1
 * @returns 去季节后的需求；分母为 0 时返回原需求
 */
export function deseasonalize(demand: number, seasonal: number, event = 1): number {
  const denominator = seasonal * event;
  if (denominator === 0) return demand;
  return demand / denominator;
}

/**
 * 平滑趋势：T = βG + (1 − β) × 上期趋势。
 * @param beta 趋势平滑系数
 * @param change 本期基线相对上期基线的变化
 * @param previous 上一期平滑趋势
 * @returns 本期平滑趋势
 */
export function smoothTrend(beta: number, change: number, previous: number): number {
  return beta * change + (1 - beta) * previous;
}

/**
 * 补偿指数平滑的滞后：A = B + T / α。α 为 0 时只返回基线。
 * @param baseline 平滑基线
 * @param trend 平滑趋势
 * @param alpha 水平平滑系数
 * @returns 调整后的水平
 */
export function compensateLag(baseline: number, trend: number, alpha: number): number {
  if (alpha === 0) return baseline;
  return baseline + trend / alpha;
}

/**
 * 按趋势把下一期调整水平向外推：A(t+h) = A(t+1) + (h − 1) × T。
 * @param nextAdjusted 下一期调整水平
 * @param trend 平滑趋势
 * @param horizonStep 向前的步数，1 表示下一期
 * @returns 该步的调整水平
 */
export function projectLevel(nextAdjusted: number, trend: number, horizonStep: number): number {
  return nextAdjusted + (horizonStep - 1) * trend;
}

/**
 * 标准正态分位数，对应 Excel 的 NORMSINV，使用 Acklam 有理逼近。
 * @param probability 0 到 1 之间的概率
 * @returns 标准正态分位数
 */
export function normsInv(probability: number): number {
  if (probability <= 0 || probability >= 1) {
    throw new Error("服务水平必须在 0 和 1 之间");
  }
  const a = [
    -3.969683028665376e1, 2.209460984245205e2, -2.759285104469687e2, 1.38357751867269e2,
    -3.066479806614716e1, 2.506628277459239,
  ];
  const b = [
    -5.447609879822406e1, 1.615858368580409e2, -1.556989798598866e2, 6.680131188771972e1,
    -1.328068155288572e1,
  ];
  const c = [
    -7.784894002430293e-3, -3.223964580411365e-1, -2.400758277161838, -2.549732539343734,
    4.374664141464968, 2.938163982698783,
  ];
  const d = [7.784695709041462e-3, 3.224671290700398e-1, 2.445134137142996, 3.754408661907416];
  const plow = 0.02425;
  const phigh = 1 - plow;
  if (probability < plow) {
    const q = Math.sqrt(-2 * Math.log(probability));
    return (
      (((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) /
      ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1)
    );
  }
  if (probability > phigh) {
    const q = Math.sqrt(-2 * Math.log(1 - probability));
    return -(
      (((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) /
      ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1)
    );
  }
  const q = probability - 0.5;
  const r = q * q;
  return (
    (((((a[0] * r + a[1]) * r + a[2]) * r + a[3]) * r + a[4]) * r + a[5]) * q /
    (((((b[0] * r + b[1]) * r + b[2]) * r + b[3]) * r + b[4]) * r + 1)
  );
}

/**
 * 按提前期与订货周期把目标服务水平换成订单周期服务水平。
 * ASL = 1 − (1 − SL)^(提前期 / 订货周期)，并限制在 50% 到 99.9%。
 * @param serviceLevel 目标服务水平
 * @param leadTimeDays 提前期天数
 * @param orderCycleDays 订货周期天数
 * @returns 用于查标准正态分位数的服务水平
 */
export function adjustedServiceLevel(
  serviceLevel: number,
  leadTimeDays: number,
  orderCycleDays: number,
): number {
  const service = Math.min(Math.max(serviceLevel, 0.5), 0.999);
  const ratio = orderCycleDays <= 0 ? 1 : leadTimeDays / orderCycleDays;
  const raw = 1 - (1 - service) ** ratio;
  if (!Number.isFinite(raw)) return 0.5;
  return Math.min(Math.max(raw, 0.5), 0.999);
}

/**
 * 预测误差的样本标准差：对 (实际 − 预测) 求平方和后除以 n − 1 再开方。
 * 不用百分比误差，也不围绕残差均值计算。
 * @param actuals 实际需求
 * @param forecasts 同期预测，null 的期会被跳过
 * @returns 标准差；有效样本不足 2 期时返回 0
 */
export function forecastErrorSigma(actuals: number[], forecasts: Array<number | null>): number {
  const squares: number[] = [];
  for (let index = 0; index < actuals.length; index += 1) {
    const forecast = forecasts[index];
    if (forecast == null || !Number.isFinite(forecast)) continue;
    squares.push((actuals[index] - forecast) ** 2);
  }
  if (squares.length < 2) return 0;
  return Math.sqrt(squares.reduce((sum, value) => sum + value, 0) / (squares.length - 1));
}

/**
 * 安全库存：Z × σ × √(提前期天数 / 预测间隔天数)。
 * @param z 调整后服务水平对应的标准正态分位数
 * @param sigma 预测误差标准差
 * @param leadTimeDays 提前期天数
 * @param intervalDays 一个预测期间隔的天数
 * @returns 安全库存；Z、σ 或间隔不大于 0 时返回 0
 */
export function safetyStock(
  z: number,
  sigma: number,
  leadTimeDays: number,
  intervalDays: number,
): number {
  if (intervalDays <= 0 || sigma <= 0 || z <= 0) return 0;
  return z * sigma * Math.sqrt(leadTimeDays / intervalDays);
}

/**
 * 再订货点：提前期需求 + 安全库存。
 * @param leadTimeDemand 提前期内的预期需求
 * @param stock 安全库存
 * @returns 再订货点
 */
export function reorderPoint(leadTimeDemand: number, stock: number): number {
  return leadTimeDemand + stock;
}

/**
 * 单位年持有成本：单位成本 × 年持有费率。
 * @param unitCost 单位成本
 * @param rate 年持有费率
 * @returns 每件每年的持有成本
 */
export function carryingCostPerUnit(unitCost: number, rate: number): number {
  return unitCost * rate;
}

/**
 * 每行订单成本：(年人工 + 年固定费用) / 年订单行数。
 * @param annualLabor 年人工成本
 * @param annualFixed 年固定费用
 * @param orderLines 年订单行数
 * @returns 每行订单成本；行数不大于 0 时返回 0
 */
export function orderCostPerLine(annualLabor: number, annualFixed: number, orderLines: number): number {
  if (orderLines <= 0) return 0;
  return (annualLabor + annualFixed) / orderLines;
}

/**
 * 经济订货量：√(2 × 年需求 × 订单成本 / 单位年持有成本)。
 * @param annualDemand 年需求
 * @param orderCost 每笔订单成本
 * @param holdingCostPerUnit 单位年持有成本
 * @returns 订货量；任一输入不大于 0 时返回 0
 */
export function economicOrderQuantity(
  annualDemand: number,
  orderCost: number,
  holdingCostPerUnit: number,
): number {
  if (annualDemand <= 0 || orderCost <= 0 || holdingCostPerUnit <= 0) return 0;
  return Math.sqrt((2 * annualDemand * orderCost) / holdingCostPerUnit);
}

/**
 * 把期间起始日映射成季节序号。按周取 ISO 周，按月取月份。
 * @param periodStart 期间起始日，格式 YYYY-MM-DD
 * @param interval 预测间隔
 * @returns 周序号 1–53，或月份 1–12
 */
export function seasonKey(periodStart: string, interval: ForecastInterval): number {
  const [year, month, day] = periodStart.split("-").map(Number);
  if (interval === "month") return month;
  const date = new Date(Date.UTC(year, month - 1, day));
  const weekday = date.getUTCDay() || 7;
  date.setUTCDate(date.getUTCDate() + 4 - weekday);
  const yearStart = new Date(Date.UTC(date.getUTCFullYear(), 0, 1));
  return Math.ceil(((date.getTime() - yearStart.getTime()) / 86400000 + 1) / 7);
}

/**
 * 从期间起始日前进若干个预测间隔。
 * @param periodStart 期间起始日，格式 YYYY-MM-DD
 * @param count 前进的期数，可以为负
 * @param interval 预测间隔
 * @returns 新的 YYYY-MM-DD
 */
export function addPeriods(periodStart: string, count: number, interval: ForecastInterval): string {
  const [year, month, day] = periodStart.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  if (interval === "week") date.setUTCDate(date.getUTCDate() + 7 * count);
  else date.setUTCMonth(date.getUTCMonth() + count);
  return date.toISOString().slice(0, 10);
}

/**
 * 未指定权重时，按 1 到 n 递增并归一化，最近一期权重最高。
 * @param window 窗口长度
 * @returns 从最早一期到最近一期的权重
 */
function defaultWeights(window: number): number[] {
  const raw = Array.from({ length: window }, (_, index) => index + 1);
  const sum = raw.reduce((total, value) => total + value, 0);
  return raw.map((value) => value / sum);
}

/**
 * 一个预测期折算的天数。周为 7 天，月按 30 天。
 * @param interval 预测间隔
 * @returns 天数
 */
function intervalDays(interval: ForecastInterval): number {
  return interval === "week" ? 7 : 30;
}

/**
 * 读取该期季节指数。没有配置或指数为 0 时按 1 处理，避免除零。
 * @param periodStart 期间起始日，格式 YYYY-MM-DD
 * @param input 计划输入
 * @returns 季节指数
 */
function lookupSeason(periodStart: string, input: PlanningInput): number {
  const key = seasonKey(periodStart, input.interval);
  const value = input.seasonal[key];
  return value == null || value === 0 ? 1 : value;
}

/**
 * 组装一个预测点。有实际需求和预测值时写入相对误差。
 * @param periodStart 期间起始日
 * @param isFuture 是否为未来期
 * @param actualD 实际需求，未来期为 null
 * @param n 去季节后的底层需求
 * @param b 平滑基线
 * @param g 基线变化
 * @param t 平滑趋势
 * @param a 调整后水平
 * @param s 季节指数
 * @param e 事件指数
 * @param f 最终预测
 * @returns 预测点
 */
function point(
  periodStart: string,
  isFuture: boolean,
  actualD: number | null,
  n: number | null,
  b: number | null,
  g: number | null,
  t: number | null,
  a: number | null,
  s: number,
  e: number,
  f: number | null,
): ForecastPoint {
  const errorPct = actualD != null && actualD !== 0 && f != null ? forecastError(f, actualD) : null;
  return { periodStart, isFuture, actualD, n, b, g, t, a, s, e, f, errorPct };
}

/**
 * 按上期法、移动平均、加权移动平均、指数平滑或回归生成历史期预测。
 * 回归只用该期之前的样本拟合。
 * @param input 计划输入
 * @returns 与历史等长的预测序列
 */
function simpleForecasts(input: PlanningInput): Array<number | null> {
  const demands = input.history.map((row) => row.demand);
  if (input.method === "last_period") return lastPeriodForecasts(demands);
  if (input.method === "moving_average") return movingAverageForecasts(demands, input.movingWindow);
  if (input.method === "weighted_moving_average") {
    const weights = input.weights?.length ? input.weights : defaultWeights(input.movingWindow);
    return weightedMovingAverageForecasts(demands, weights);
  }
  if (input.method === "exponential_smoothing") return exponentialSmoothingForecasts(demands, input.alpha);
  const forecasts: Array<number | null> = demands.map(() => null);
  for (let index = 2; index < input.history.length; index += 1) {
    const previous = input.history.slice(0, index);
    const fitted = linearRegression(
      previous.map((row, position) => row.covariate ?? position),
      previous.map((row) => row.demand),
    );
    const x = input.history[index].covariate ?? index;
    forecasts[index] = fitted.a + fitted.b * x;
  }
  return forecasts;
}

/**
 * 八步法：去季节、平滑基线与趋势、补偿滞后，再乘回季节和事件指数，并外推未来期。
 * 首期基线等于底层需求，趋势为 0；之后基线按 αN + (1 − α)B 更新。
 * @param input 计划输入
 * @returns 历史期与未来期预测点
 */
function eightStep(input: PlanningInput): ForecastPoint[] {
  const points: ForecastPoint[] = [];
  let prevB = 0;
  let prevT = 0;
  let nextB = 0;
  input.history.forEach((row, index) => {
    const seasonal = lookupSeason(row.periodStart, input);
    const event = input.events[row.periodStart] ?? 1;
    const n = deseasonalize(row.demand, seasonal, event);
    const baseline = index === 0 ? n : nextB;
    const change = index === 0 ? 0 : baseline - prevB;
    const trend = index === 0 ? 0 : smoothTrend(input.beta, change, prevT);
    const adjusted = index === 0 ? baseline : compensateLag(baseline, trend, input.alpha);
    const forecast = adjusted * seasonal * event;
    points.push(point(row.periodStart, false, row.demand, n, baseline, change, trend, adjusted, seasonal, event, forecast));
    prevB = baseline;
    prevT = trend;
    nextB = input.alpha * n + (1 - input.alpha) * baseline;
  });
  const changeNext = nextB - prevB;
  const trendNext = smoothTrend(input.beta, changeNext, prevT);
  const adjustedNext = compensateLag(nextB, trendNext, input.alpha);
  let cursor = input.history[input.history.length - 1]?.periodStart ?? "2026-01-01";
  for (let step = 1; step <= input.horizon; step += 1) {
    cursor = addPeriods(cursor, 1, input.interval);
    const seasonal = lookupSeason(cursor, input);
    const event = input.events[cursor] ?? 1;
    const adjusted = projectLevel(adjustedNext, trendNext, step);
    points.push(
      point(
        cursor,
        true,
        null,
        null,
        step === 1 ? nextB : null,
        step === 1 ? changeNext : null,
        trendNext,
        adjusted,
        seasonal,
        event,
        adjusted * seasonal * event,
      ),
    );
  }
  return points;
}

/**
 * 非八步法未来期使用的水平锚点。回归按下一期自变量外推。
 * @param input 计划输入
 * @param historical 历史期预测
 * @returns 未来期基准预测
 */
function futureAnchor(input: PlanningInput, historical: Array<number | null>): number {
  const demands = input.history.map((row) => row.demand);
  if (input.method === "last_period") return demands[demands.length - 1] ?? 0;
  if (input.method === "exponential_smoothing") {
    let level = demands[0] ?? 0;
    for (let index = 1; index < demands.length; index += 1) {
      level = input.alpha * demands[index] + (1 - input.alpha) * level;
    }
    return level;
  }
  if (input.method === "regression" && input.history.length >= 2) {
    const fitted = linearRegression(
      input.history.map((row, position) => row.covariate ?? position),
      demands,
    );
    return fitted.a + fitted.b * input.history.length;
  }
  for (let index = historical.length - 1; index >= 0; index -= 1) {
    if (historical[index] != null) return historical[index] as number;
  }
  return demands[demands.length - 1] ?? 0;
}

/**
 * 生成历史期和未来期预测点。八步法走专用流程，其余方法用锚点外推。
 * @param input 计划输入
 * @returns 全部预测点
 */
function buildPoints(input: PlanningInput): ForecastPoint[] {
  if (input.method === "eight_step") return eightStep(input);
  const forecasts = simpleForecasts(input);
  const anchor = futureAnchor(input, forecasts);
  const points = input.history.map((row, index) => {
    const seasonal = lookupSeason(row.periodStart, input);
    const event = input.events[row.periodStart] ?? 1;
    const forecast = forecasts[index];
    return point(
      row.periodStart,
      false,
      row.demand,
      deseasonalize(row.demand, seasonal, event),
      forecast,
      null,
      null,
      forecast,
      seasonal,
      event,
      forecast,
    );
  });
  let cursor = input.history[input.history.length - 1]?.periodStart ?? "2026-01-01";
  let regressionBase = input.history.length;
  for (let step = 1; step <= input.horizon; step += 1) {
    cursor = addPeriods(cursor, 1, input.interval);
    const seasonal = lookupSeason(cursor, input);
    const event = input.events[cursor] ?? 1;
    let forecast = anchor;
    if (input.method === "regression" && input.history.length >= 2) {
      const fitted = linearRegression(
        input.history.map((row, position) => row.covariate ?? position),
        input.history.map((row) => row.demand),
      );
      forecast = fitted.a + fitted.b * regressionBase;
      regressionBase += 1;
    }
    points.push(point(cursor, true, null, null, forecast, null, null, forecast, seasonal, event, forecast));
  }
  return points;
}

/**
 * 计算一条物料的预测、安全库存、再订货点和 EOQ。
 * 缺货期和一次性需求应在传入前剔除。历史不足两期时抛错。
 * @param input 历史需求与计划参数
 * @returns 预测点与补货参数
 */
export function planItem(input: PlanningInput): PlanningResult {
  if (input.history.length < 2) throw new Error("至少需要两期需求");
  const points = buildPoints(input);
  const actuals: number[] = [];
  const forecasts: Array<number | null> = [];
  for (const row of points) {
    if (row.isFuture || row.actualD == null) continue;
    actuals.push(row.actualD);
    forecasts.push(row.f);
  }
  const sigma = forecastErrorSigma(actuals, forecasts);
  const asl = adjustedServiceLevel(input.serviceLevel, input.leadTimeDays, input.orderCycleDays);
  const z = normsInv(asl);
  const days = intervalDays(input.interval);
  const stock = safetyStock(z, sigma, input.leadTimeDays, days);
  const future = points.filter((row) => row.isFuture && row.f != null).map((row) => row.f as number);
  const historyAverage =
    input.history.reduce((sum, row) => sum + row.demand, 0) / input.history.length;
  const perPeriod = future.length
    ? future.reduce((sum, value) => sum + value, 0) / future.length
    : historyAverage;
  const leadTimeDemand = perPeriod * (input.leadTimeDays / days);
  const periodsPerYear = input.interval === "week" ? 52 : 12;
  const annualDemand =
    input.annualDemandOverride != null && input.annualDemandOverride > 0
      ? input.annualDemandOverride
      : perPeriod * periodsPerYear;
  const carryingCost = carryingCostPerUnit(input.unitCost, input.carryingCostRate);
  const eoq = economicOrderQuantity(annualDemand, input.orderCost, carryingCost);
  return {
    points,
    sigma,
    serviceLevel: input.serviceLevel,
    asl,
    z,
    safetyStock: stock,
    leadTimeDemand,
    reorderPoint: reorderPoint(leadTimeDemand, stock),
    annualDemand,
    orderCost: input.orderCost,
    carryingCost,
    eoq,
  };
}
