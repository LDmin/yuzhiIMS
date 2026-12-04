/**
 * 金额保留两位小数。
 * @param value 原始金额
 * @returns 分位四舍五入后的数
 */
export function money(value: number) {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

/**
 * 单位成本保留六位小数。结果为负时记 0。
 * @param value 原始成本
 * @returns 非负单位成本
 */
export function unitCostOf(value: number) {
  const rounded = Math.round((value + Number.EPSILON) * 1_000_000) / 1_000_000;
  return rounded < 0 ? 0 : rounded;
}

/**
 * 采购入库或采购退货后的移动平均。退货时 qty 传负数。库存耗尽时保留原成本。
 * @param onHand 变动前现存
 * @param cost 变动前单位成本
 * @param qty 带符号的数量
 * @param price 本次单价
 * @returns 新的单位成本
 */
export function movingAverage(onHand: number, cost: number, qty: number, price: number) {
  const next = onHand + qty;
  if (next <= 1e-9) return unitCostOf(cost);
  return unitCostOf((onHand * cost + qty * price) / next);
}

/** 补货缺口：再订货点 − 现存 − 在途 + 占用。 */
export function replenishmentGap(reorderPoint: number, onHand: number, inTransit: number, allocated: number) {
  return reorderPoint - onHand - inTransit + allocated;
}
