import { api } from "../api";

export interface StaffMember {
  id: string;
  username: string;
  displayName: string;
  enabled: boolean;
  canQuery: boolean;
  canInbound: boolean;
  canOutbound: boolean;
  canPurchase: boolean;
  canSales: boolean;
  canFinance: boolean;
  canApprove: boolean;
}

export interface CreateUserInput {
  username: string;
  password: string;
  displayName: string;
  canQuery: boolean;
  canInbound: boolean;
  canOutbound: boolean;
  canPurchase: boolean;
  canSales: boolean;
  canFinance: boolean;
  canApprove: boolean;
}

/**
 * 读取全部查询员。
 */
export function listUsers() {
  return api<StaffMember[]>("/api/users");
}

/**
 * 新建查询员。
 */
export function createUser(body: CreateUserInput) {
  return api("/api/users", { method: "POST", body: JSON.stringify(body) });
}

/**
 * 修改查询员的权限或启用状态。
 */
export function updateUser(id: string, patch: Partial<StaffMember>) {
  return api<StaffMember>(`/api/users/${id}`, { method: "PATCH", body: JSON.stringify(patch) });
}
