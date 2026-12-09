const ORDER_STATUSES = new Set([
  "draft",
  "confirmed",
  "partial",
  "received",
  "shipped",
  "closed",
  "cancelled",
]);

/**
 * 把采购/销售订单状态码翻成当前语言文案。
 */
export function orderStatusLabel(t: (key: string) => string, status: string) {
  if (ORDER_STATUSES.has(status)) return t(`admin.orders.status.${status}`);
  return status;
}
