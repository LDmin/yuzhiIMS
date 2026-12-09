import { isSuperAdmin, translate, type AppRole } from "@yuzhi/shared";
import { queryClient } from "./query";

export interface SessionUser {
  id: string;
  phone: string;
  role: AppRole;
  displayName: string;
}

function t(key: string) {
  const locale = localStorage.getItem("yuzhi_super_admin_locale") === "en" ? "en" : "zh";
  return translate(locale, key);
}

/**
 * 仅超级管理员可进入平台控制台。
 */
export function canEnterPlatform(user: SessionUser | null | undefined) {
  return Boolean(user && isSuperAdmin(user.role));
}

export function isSuperAdminUser(user: SessionUser | null | undefined) {
  return Boolean(user && isSuperAdmin(user.role));
}

const TOKEN = "yuzhi_super_admin_token";
const USER = "yuzhi_super_admin_user";

export function getToken() {
  return localStorage.getItem(TOKEN);
}

export function currentUser(): SessionUser | null {
  const raw = localStorage.getItem(USER);
  return raw ? (JSON.parse(raw) as SessionUser) : null;
}

export function setSession(token: string, user: SessionUser) {
  localStorage.setItem(TOKEN, token);
  localStorage.setItem(USER, JSON.stringify(user));
}

export function clearSession() {
  localStorage.removeItem(TOKEN);
  localStorage.removeItem(USER);
}

export async function api<T>(path: string, options: RequestInit = {}): Promise<T> {
  const headers = new Headers(options.headers);
  if (options.body) headers.set("Content-Type", "application/json");
  const token = getToken();
  if (token) headers.set("Authorization", `Bearer ${token}`);
  const response = await fetch(path, { ...options, headers });
  const data = await response.json().catch(() => ({}));
  if (response.status === 401 && !path.endsWith("/auth/login")) {
    clearSession();
    queryClient.clear();
    if (!window.location.pathname.startsWith("/login")) window.location.href = "/login";
  }
  if (!response.ok) {
    const message = (data as { message?: string | string[] }).message;
    throw new Error(Array.isArray(message) ? message.join("；") : message || t("common.requestFailed"));
  }
  return data as T;
}

export async function downloadFile(path: string, filename: string) {
  const headers = new Headers();
  const token = getToken();
  if (token) headers.set("Authorization", `Bearer ${token}`);
  const response = await fetch(path, { headers });
  if (!response.ok) throw new Error(t("common.downloadFailed"));
  const blob = await response.blob();
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}
