import { api, type SessionUser } from "../api";

/**
 * 用手机号密码换前台会话。
 */
export function login(phone: string, password: string) {
  return api<{ accessToken: string; user: SessionUser }>("/api/auth/login", {
    method: "POST",
    body: JSON.stringify({ phone, password }),
  });
}

/**
 * 读取当前登录用户。
 */
export function currentSession() {
  return api<SessionUser>("/api/auth/me");
}

/**
 * 用后台票据换前台会话。
 */
export function exchangeTicket(ticket: string) {
  return api<{ accessToken: string; user: SessionUser }>("/api/auth/sso/exchange", {
    method: "POST",
    body: JSON.stringify({ ticket }),
  });
}
