import { createParamDecorator, ExecutionContext, SetMetadata } from "@nestjs/common";
import { AppRole } from "@yuzhi/shared";

export type StaffPermission =
  | "query"
  | "inbound"
  | "outbound"
  | "purchase"
  | "sales"
  | "finance"
  | "approve"
  | "approve_purchase"
  | "approve_sales"
  | "adjust"
  | "stocktake"
  | "transfer"
  | "org"
  | "items";

export interface AuthUser {
  id: string;
  phone: string;
  role: AppRole;
  displayName: string;
  enabled: boolean;
  canQuery: boolean;
  canInbound: boolean;
  canOutbound: boolean;
  canPurchase: boolean;
  canSales: boolean;
  canFinance: boolean;
  canApprove: boolean;
  canAdjust: boolean;
  canApprovePurchase: boolean;
  canApproveSales: boolean;
  canStocktake: boolean;
  canTransfer: boolean;
  canManageOrg: boolean;
  canManageItems: boolean;
  companyId: string | null;
  companyName: string | null;
  companyExpiresAt: string | null;
  companyGrace: boolean;
  needsCompany: boolean;
  warehouseIds: string[];
}

export const IS_PUBLIC = "isPublic";
/**
 * 标记接口无需登录即可访问。
 * @returns 路由元数据装饰器
 */
export const Public = () => SetMetadata(IS_PUBLIC, true);
export const ROLES_KEY = "roles";
/**
 * 限制接口只允许指定角色访问。
 * @param roles 允许的角色
 * @returns 路由元数据装饰器
 */
export const Roles = (...roles: AppRole[]) => SetMetadata(ROLES_KEY, roles);
export const STAFF_KEY = "staff";
/**
 * 限制成员必须具备其中一项业务权限；公司所有者/管理员通过成员权限位放行。超级管理员不办业务。
 * @param perms 查询、入库、出库等
 * @returns 路由元数据装饰器
 */
export const Staff = (...perms: StaffPermission[]) => SetMetadata(STAFF_KEY, perms);

/**
 * 取出当前请求上已校验的登录用户。
 * @returns 参数装饰器
 */
export const CurrentUser = createParamDecorator((_data: unknown, ctx: ExecutionContext): AuthUser => {
  return ctx.switchToHttp().getRequest().user as AuthUser;
});
