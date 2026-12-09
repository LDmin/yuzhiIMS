import { api } from "../api";

export interface PlatformUser {
  id: string;
  phone: string;
  displayName: string;
  enabled: boolean;
}

export function listUsers() {
  return api<PlatformUser[]>("/api/users");
}

export function createUser(body: { phone: string; password: string; displayName: string }) {
  return api<PlatformUser>("/api/users", { method: "POST", body: JSON.stringify(body) });
}

export function updateUser(id: string, patch: { enabled?: boolean; displayName?: string }) {
  return api<PlatformUser>(`/api/users/${id}`, { method: "PATCH", body: JSON.stringify(patch) });
}
