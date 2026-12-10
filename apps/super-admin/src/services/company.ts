import { api } from "../api";

export interface CompanyInfo {
  id: string;
  code: string;
  name: string;
  enabled: boolean;
  plan: string;
  feeRemark: string | null;
  expiresAt: string;
  graceEndsAt: string;
  grace: boolean;
  usable: boolean;
  memberCount?: number;
}

export interface PlatformCompanyMember {
  id: string;
  kind: "owner" | "admin" | "member";
  departmentId: string | null;
  department: { id: string; code: string; name: string } | null;
  user: { id: string; phone: string; displayName: string; enabled: boolean };
  canQuery: boolean;
  canInbound: boolean;
  canOutbound: boolean;
  canAdjust: boolean;
  canPurchase: boolean;
  canSales: boolean;
  canApprovePurchase: boolean;
  canApproveSales: boolean;
  canFinance: boolean;
  canStocktake: boolean;
  canTransfer: boolean;
  canManageOrg: boolean;
  canManageItems: boolean;
  warehouseIds: string[];
}

export interface PlatformDepartment {
  id: string;
  code: string;
  name: string;
  parentId: string | null;
}

export interface PlatformWarehouse {
  id: string;
  code: string;
  name: string;
}

export type PlatformMemberPatch = {
  displayName?: string;
  phone?: string;
  password?: string;
  enabled?: boolean;
  kind?: "admin" | "member";
  departmentId?: string | null;
  warehouseIds?: string[];
  canQuery?: boolean;
  canInbound?: boolean;
  canOutbound?: boolean;
  canAdjust?: boolean;
  canPurchase?: boolean;
  canSales?: boolean;
  canApprovePurchase?: boolean;
  canApproveSales?: boolean;
  canFinance?: boolean;
  canStocktake?: boolean;
  canTransfer?: boolean;
  canManageOrg?: boolean;
  canManageItems?: boolean;
};

/**
 * 平台管理员列出全部公司。
 */
export function listPlatformCompanies() {
  return api<CompanyInfo[]>("/api/platform/companies");
}

/**
 * 平台管理员修改启用状态、到期日、套餐和费用备注。
 */
export function updatePlatformCompany(
  id: string,
  patch: { enabled?: boolean; expiresAt?: string; plan?: string; feeRemark?: string },
) {
  return api<CompanyInfo>(`/api/platform/companies/${id}`, { method: "PATCH", body: JSON.stringify(patch) });
}

export interface UnassignedPlatformUser {
  id: string;
  phone: string;
  displayName: string;
  enabled: boolean;
}

/**
 * 平台管理员查看某公司人员。
 */
export function listPlatformCompanyMembers(companyId: string) {
  return api<PlatformCompanyMember[]>(`/api/platform/companies/${companyId}/members`);
}

/**
 * 平台管理员查看未加入公司的人员。
 */
export function listUnassignedPlatformUsers() {
  return api<UnassignedPlatformUser[]>("/api/platform/unassigned-users");
}

/**
 * 平台管理员修改未入公司人员。
 */
export function updateUnassignedPlatformUser(
  id: string,
  patch: { displayName?: string; phone?: string; password?: string; enabled?: boolean },
) {
  return api<UnassignedPlatformUser>(`/api/platform/unassigned-users/${id}`, {
    method: "PATCH",
    body: JSON.stringify(patch),
  });
}

/**
 * 平台管理员查看某公司部门。
 */
export function listPlatformCompanyDepartments(companyId: string) {
  return api<PlatformDepartment[]>(`/api/platform/companies/${companyId}/departments`);
}

/**
 * 平台管理员查看某公司仓库。
 */
export function listPlatformCompanyWarehouses(companyId: string) {
  return api<PlatformWarehouse[]>(`/api/platform/companies/${companyId}/warehouses`);
}

/**
 * 平台管理员修改公司人员。
 */
export function updatePlatformCompanyMember(companyId: string, memberId: string, patch: PlatformMemberPatch) {
  return api<PlatformCompanyMember>(`/api/platform/companies/${companyId}/members/${memberId}`, {
    method: "PATCH",
    body: JSON.stringify(patch),
  });
}
