import { api } from "../api";

export interface CompanyInfo {
  id: string;
  code: string;
  name: string;
  enabled: boolean;
  expiresAt: string;
  graceEndsAt: string;
  grace: boolean;
  usable: boolean;
  memberCount?: number;
  kind?: string;
  department?: { id: string; code: string; name: string } | null;
}

export interface DepartmentRow {
  id: string;
  code: string;
  name: string;
}

export interface MemberPerms {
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
}

export interface MemberRow extends MemberPerms {
  id: string;
  kind: "owner" | "admin" | "member";
  departmentId: string | null;
  department: { id: string; code: string; name: string } | null;
  warehouseIds: string[];
  user: {
    id: string;
    username: string;
    displayName: string;
    enabled: boolean;
  };
}

/**
 * 当前用户注册自己的公司。
 */
export function createCompany(input: { code: string; name: string }) {
  return api<CompanyInfo>("/api/companies", { method: "POST", body: JSON.stringify(input) });
}

/**
 * 当前所在公司。
 */
export function currentCompany() {
  return api<CompanyInfo | null>("/api/companies/current");
}

/**
 * 平台管理员列出全部公司。
 */
export function listPlatformCompanies() {
  return api<CompanyInfo[]>("/api/platform/companies");
}

/**
 * 平台管理员修改启用状态或到期日。
 */
export function updatePlatformCompany(id: string, patch: { enabled?: boolean; expiresAt?: string }) {
  return api<CompanyInfo>(`/api/platform/companies/${id}`, { method: "PATCH", body: JSON.stringify(patch) });
}

export function listDepartments() {
  return api<DepartmentRow[]>("/api/company/departments");
}

export function createDepartment(input: { code: string; name: string }) {
  return api<DepartmentRow>("/api/company/departments", { method: "POST", body: JSON.stringify(input) });
}

export function deleteDepartment(id: string) {
  return api<{ id: string }>(`/api/company/departments/${id}`, { method: "DELETE" });
}

export function listMembers() {
  return api<MemberRow[]>("/api/company/members");
}

export function createMember(
  input: MemberPerms & {
    username: string;
    password: string;
    displayName: string;
    kind?: "admin" | "member";
    departmentId?: string;
    warehouseIds?: string[];
  },
) {
  return api<MemberRow>("/api/company/members", { method: "POST", body: JSON.stringify(input) });
}

export function updateMember(
  id: string,
  patch: Partial<MemberPerms> & {
    enabled?: boolean;
    kind?: "admin" | "member";
    departmentId?: string;
    warehouseIds?: string[];
  },
) {
  return api<MemberRow>(`/api/company/members/${id}`, { method: "PATCH", body: JSON.stringify(patch) });
}
