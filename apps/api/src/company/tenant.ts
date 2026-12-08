import { ForbiddenException } from "@nestjs/common";
import { isAdminRole, type AppRole } from "@yuzhi/shared";

export const TRIAL_DAYS = 15;
export const GRACE_DAYS = 30;

export interface TenantScope {
  companyId: string | null;
  warehouseIds: string[];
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
 * 平台管理员不按公司过滤；公司用户只看本公司，并可再限制到指定仓库。
 * @param user 当前用户
 */
export function tenantScope(user: { role: AppRole; companyId?: string | null; warehouseIds?: string[] }): TenantScope | undefined {
  if (isAdminRole(user.role)) return undefined;
  return { companyId: user.companyId ?? null, warehouseIds: user.warehouseIds ?? [] };
}

/**
 * 公司用户操作仓库时，仓库必须属于本公司，且在授权范围内。
 * @param scope 当前租户范围；平台管理员不传
 * @param warehouse 目标仓库
 */
export function assertTenantWarehouse(
  scope: TenantScope | undefined,
  warehouse: { id: string; companyId: string | null },
) {
  if (!scope?.companyId) return;
  if (warehouse.companyId !== scope.companyId) throw new ForbiddenException("仓库不属于当前公司");
  if (scope.warehouseIds.length && !scope.warehouseIds.includes(warehouse.id)) {
    throw new ForbiddenException("没有该仓库的操作权限");
  }
}
