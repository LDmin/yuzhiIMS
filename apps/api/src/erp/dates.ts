/**
 * 取上海时区的日期键。
 * @param date 时间点
 * @returns YYYY-MM-DD
 */
export function shanghaiDay(date: Date) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "Asia/Shanghai",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  const read = (type: string) => parts.find((part) => part.type === type)?.value ?? "";
  return `${read("year")}-${read("month")}-${read("day")}`;
}

/**
 * 上海日期加减天数。
 * @param day YYYY-MM-DD
 * @param delta 天数，可为负
 * @returns 新的日期键
 */
export function addDays(day: string, delta: number) {
  const [year, month, date] = day.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, date + delta)).toISOString().slice(0, 10);
}

/**
 * 两个上海日期相差的整天数。
 * @param later 较晚的日期键
 * @param earlier 较早的日期键
 * @returns 天数
 */
export function daysBetween(later: string, earlier: string) {
  const [ly, lm, ld] = later.split("-").map(Number);
  const [ey, em, ed] = earlier.split("-").map(Number);
  const left = Date.UTC(ly, lm - 1, ld);
  const right = Date.UTC(ey, em - 1, ed);
  return Math.round((left - right) / 86_400_000);
}

/**
 * 按预测周期取期间起始日。周从周一开始，月从 1 日开始。
 * @param at 业务时间
 * @param interval 周或月
 * @returns UTC 零点
 */
export function periodStart(at: Date, interval: "week" | "month") {
  const day = shanghaiDay(at);
  if (interval === "month") return new Date(`${day.slice(0, 7)}-01T00:00:00.000Z`);
  const [year, month, date] = day.split("-").map(Number);
  const utc = new Date(Date.UTC(year, month - 1, date));
  const weekday = utc.getUTCDay();
  const delta = weekday === 0 ? 6 : weekday - 1;
  utc.setUTCDate(utc.getUTCDate() - delta);
  return new Date(`${utc.toISOString().slice(0, 10)}T00:00:00.000Z`);
}
