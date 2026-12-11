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
/** 平台角色：普通用户（含公司成员）与超级管理员。无系统管理员。 */
export type AppRole = "viewer" | "super_admin";

/**
 * 公司成员业务权限。用于裁剪 AI 写工具，与页面接口 can* 对齐。
 * 未传时不做 can* 过滤（兼容旧调用 / 评测只测 channel）。
 */
export interface AiToolCaps {
  canInbound?: boolean;
  canOutbound?: boolean;
  canPurchase?: boolean;
  canAdjust?: boolean;
}

/**
 * 是否平台超级管理员（只管租户，不办业务）。
 */
export function isSuperAdmin(role: AppRole): boolean {
  return role === "super_admin";
}

/**
 * @deprecated 已无系统管理员角色；请改用公司成员 canManageOrg / isSuperAdmin。
 */
export function isAdminRole(role: AppRole): boolean {
  return isSuperAdmin(role);
}

/**
 * 规范化中国大陆手机号（去空格、去 +86）。
 */
export function normalizePhone(raw: string): string {
  return raw.trim().replace(/\s+/g, "").replace(/^\+86/, "");
}

/**
 * 是否合法的 11 位手机号。
 */
export function isValidPhone(phone: string): boolean {
  return /^1\d{10}$/.test(normalizePhone(phone));
}

/**
 * 写类 AI 工具是否被公司权限允许。
 * `post_stock_batch` 在 schema 层：有入库或出库权即可出现；执行时再按 type 细查。
 */
export function toolPermittedByCaps(name: string, caps: AiToolCaps): boolean {
  if (name === "create_inbound") return Boolean(caps.canInbound);
  if (name === "create_outbound") return Boolean(caps.canOutbound);
  if (name === "adjust_stock") return Boolean(caps.canAdjust);
  if (name === "create_purchase_draft") return Boolean(caps.canPurchase);
  if (name === "post_stock_batch") return Boolean(caps.canInbound || caps.canOutbound);
  return true;
}

/**
 * 批量出入库按单据类型校验权限。
 */
export function batchStockPermitted(type: string, caps: AiToolCaps): boolean {
  if (type === "inbound") return Boolean(caps.canInbound);
  if (type === "outbound") return Boolean(caps.canOutbound);
  return false;
}

/**
 * 按入口返回允许调用的 AI 工具名；可选再按公司 can* 收紧写工具。
 * 业务后台入口可用完整工具；前台仅查询。超级管理员不走业务后台。
 */
export function toolsFor(channel: AiChannel, role: AppRole, caps?: AiToolCaps | null): readonly string[] {
  const base = channel === "admin" && !isSuperAdmin(role) ? ADMIN_TOOL_NAMES : PORTAL_TOOL_NAMES;
  if (!caps) return base;
  return base.filter((name) => toolPermittedByCaps(name, caps));
}

/**
 * 判断当前入口、平台角色与公司权限能否调用指定工具。
 */
export function isToolAllowed(
  channel: AiChannel,
  role: AppRole,
  name: string,
  caps?: AiToolCaps | null,
): boolean {
  return toolsFor(channel, role, caps).includes(name);
}
