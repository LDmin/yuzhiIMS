import { api, type SessionUser } from "../api";

/**
 * 用手机号密码换业务后台会话。
 */
export function login(phone: string, password: string) {
  return api<{ accessToken: string; user: SessionUser }>("/api/auth/login", {
    method: "POST",
    body: JSON.stringify({ phone, password }),
  });
}

/**
 * 用手机号注册。注册后创建公司即成为公司管理员。
 */
export function register(input: { phone: string; password: string; displayName: string }) {
  return api<{ accessToken: string; user: SessionUser }>("/api/auth/register", {
    method: "POST",
    body: JSON.stringify(input),
  });
}

/**
 * 读取当前登录用户（用于建公司后刷新权限）。
 */
export function fetchMe() {
  return api<SessionUser>("/api/auth/me");
}

/**
 * 签发进入前台的一次性地址。
 */
export function openPortal() {
  return api<{ portalUrl: string }>("/api/auth/sso/portal", { method: "POST" });
}

/**
 * 兑换平台控制台签发的一次性票据，建立业务后台会话。
 */
export function exchangeTicket(ticket: string) {
  return api<{ accessToken: string; user: SessionUser }>("/api/auth/sso/exchange", {
    method: "POST",
    body: JSON.stringify({ ticket }),
  });
}
