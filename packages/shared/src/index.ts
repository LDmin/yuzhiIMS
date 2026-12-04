import type { Locale } from "./i18n";
import { translate } from "./i18n";

export type { Locale, MessageVars } from "./i18n";
export { translate, catalogFor, zh as zhMessages, en as enMessages } from "./i18n";

export const FORECAST_METHODS = [
  "last_period",
  "moving_average",
  "weighted_moving_average",
  "exponential_smoothing",
  "regression",
  "eight_step",
] as const;

export type ForecastMethod = (typeof FORECAST_METHODS)[number];

/** 默认中文标签，供后端无 locale 时使用。 */
export const FORECAST_METHOD_LABEL: Record<ForecastMethod, string> = {
  last_period: "上期法",
  moving_average: "移动平均",
  weighted_moving_average: "加权移动平均",
  exponential_smoothing: "指数平滑",
  regression: "回归分析",
  eight_step: "八步法",
};

/**
 * 按界面语言返回预测方法名称（对齐讲稿：Last period / Moving average 等）。
 */
export function forecastMethodLabel(method: ForecastMethod, locale: Locale = "zh"): string {
  return translate(locale, `shared.forecastMethod.${method}`);
}

export const ADMIN_TOOL_NAMES = [
  "search_items",
  "get_stock",
  "create_inbound",
  "create_outbound",
  "post_stock_batch",
  "adjust_stock",
  "create_download",
  "list_transactions",
  "get_reorder_suggestions",
  "explain_planning",
  "list_exceptions",
  "suggest_replenishment",
  "create_purchase_draft",
  "list_purchase_orders",
  "list_sales_orders",
  "list_customer_aging",
  "list_supplier_aging",
  "simulate_plan",
  "compare_forecast_methods",
  "audit_master_data",
] as const;

export const PORTAL_TOOL_NAMES = [
  "search_items",
  "get_stock",
  "explain_planning",
  "create_download",
  "list_exceptions",
  "suggest_replenishment",
  "list_purchase_orders",
  "list_sales_orders",
  "list_customer_aging",
  "list_supplier_aging",
  "simulate_plan",
  "compare_forecast_methods",
  "audit_master_data",
] as const;

export type AiChannel = "admin" | "portal";
export type AppRole = "admin" | "viewer" | "super_admin";

/**
 * 判断角色能否进入后台并执行出入库。超级管理员包含管理员权限。
 * @param role 当前用户角色
 * @returns 管理员或超级管理员时为 true
 */
export function isAdminRole(role: AppRole): boolean {
  return role === "admin" || role === "super_admin";
}

/**
 * 按入口和角色返回允许调用的 AI 工具名。
 * 只有后台入口且角色为管理员或超级管理员时才能出入库；其余情况只返回查询工具。
 * @param channel 对话入口，admin 为后台，portal 为前台
 * @param role 当前用户角色
 * @returns 允许的工具名列表
 */
export function toolsFor(channel: AiChannel, role: AppRole): readonly string[] {
  if (channel === "admin" && isAdminRole(role)) return ADMIN_TOOL_NAMES;
  return PORTAL_TOOL_NAMES;
}

/**
 * 判断当前入口和角色能否调用指定工具。
 * @param channel 对话入口
 * @param role 当前用户角色
 * @param name 工具名
 * @returns 允许调用时为 true
 */
export function isToolAllowed(channel: AiChannel, role: AppRole, name: string): boolean {
  return toolsFor(channel, role).includes(name);
}
