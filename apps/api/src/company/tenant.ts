import { ForbiddenException } from "@nestjs/common";
import { isSuperAdmin, type AppRole } from "@yuzhi/shared";

export const TRIAL_DAYS = 15;
export const GRACE_DAYS = 30;

export interface TenantScope {
  companyId: string | null;
  warehouseIds: string[];
  /**
   * 公司成员按勾选授权。为 true 时只允许 warehouseIds 里的仓库，空列表表示不能操作任何仓库。
   * 未设置时不收窄（种子和测试里直接构造的公司范围）。
   */
  restrictWarehouses?: boolean;
}

export interface CompanyClock {
  enabled: boolean;
  expiresAt: Date;
}

/**
 * 到期日后顺延一个月仍可使用；超过宽限则应停用。
 * @param company 公司启用状态和到期时间
 * @param now 当前时间
 */
export function companyGate(company: CompanyClock, now = new Date()) {
  const graceEndsAt = new Date(company.expiresAt.getTime());
  graceEndsAt.setUTCDate(graceEndsAt.getUTCDate() + GRACE_DAYS);
  const pastGrace = now.getTime() > graceEndsAt.getTime();
  const grace = !pastGrace && now.getTime() > company.expiresAt.getTime();
  const usable = company.enabled && !pastGrace;
  return { usable, grace, pastGrace, graceEndsAt };
}

/**
 * 公司用户只看本公司；超级管理员不办业务，不给开放式全库 scope。
 * @param user 当前用户
 */
export function tenantScope(user: { role: AppRole; companyId?: string | null; warehouseIds?: string[] }): TenantScope | undefined {
  if (isSuperAdmin(user.role)) return undefined;
  const companyId = user.companyId ?? null;
  return { companyId, warehouseIds: user.warehouseIds ?? [], restrictWarehouses: Boolean(companyId) };
}

/**
 * 业务接口必须绑定公司；无公司或平台账号不可读写业务主数据。
 */
export function requireCompanyId(scope?: TenantScope): string {
  if (!scope?.companyId) throw new ForbiddenException("请先加入公司");
  return scope.companyId;
}

/**
 * 主数据查询条件：强制本公司。
 */
export function companyWhere(scope?: TenantScope): { companyId: string } {
  return { companyId: requireCompanyId(scope) };
}

/**
 * 公司用户操作仓库时，仓库必须属于本公司，且在授权范围内。
 * @param scope 当前租户范围
 * @param warehouse 目标仓库
 */
export function assertTenantWarehouse(
  scope: TenantScope | undefined,
  warehouse: { id: string; companyId: string | null },
) {
  const companyId = requireCompanyId(scope);
  if (warehouse.companyId !== companyId) throw new ForbiddenException("仓库不属于当前公司");
  const limited = scope!.restrictWarehouses || scope!.warehouseIds.length > 0;
  if (limited && !scope!.warehouseIds.includes(warehouse.id)) {
    throw new ForbiddenException("没有该仓库的操作权限");
  }
}

/**
 * 断言主数据记录属于当前公司。
 */
export function assertTenantCompany(scope: TenantScope | undefined, companyId: string | null | undefined) {
  const required = requireCompanyId(scope);
  if (companyId !== required) throw new ForbiddenException("不属于当前公司");
}

/**
 * 按公司过滤仓库（含可选授权仓库列表）。
 */
export function warehouseWhere(scope?: TenantScope): { companyId: string; id?: { in: string[] } } {
  const companyId = requireCompanyId(scope);
  if (scope!.restrictWarehouses || scope!.warehouseIds.length) return { companyId, id: { in: scope!.warehouseIds } };
  return { companyId };
}
