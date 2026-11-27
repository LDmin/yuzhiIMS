/**
 * 把数据库数值转成有限数字，空值和非数字按 0 处理。
 * @param value Prisma Decimal、字符串或空值
 * @returns 有限数字
 */
export function num(value: unknown): number {
  if (value == null) return 0;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

/**
 * 把数据库数值转成有限数字，空值和非数字保留为 null。
 * @param value Prisma Decimal、字符串或空值
 * @returns 有限数字或 null
 */
export function numOrNull(value: unknown): number | null {
  if (value == null) return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

/**
 * 把日期收成 YYYY-MM-DD。
 * @param value 日期对象或可解析的日期字符串
 * @returns UTC 日期
 */
export function day(value: Date | string): string {
  const date = value instanceof Date ? value : new Date(value);
  return date.toISOString().slice(0, 10);
}

/**
 * 把计划数值收成六位小数字符串，供 Decimal 字段写入。
 * @param value 计划结果中的数值
 * @returns 六位小数字符串；空值或非有限数返回 null
 */
export function dec(value: number | null | undefined): string | null {
  if (value == null || !Number.isFinite(value)) return null;
  return value.toFixed(6);
}
