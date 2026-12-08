import { api, type SessionUser } from "../api";

/**
 * 用账号密码换后台会话。
 */
export function login(username: string, password: string) {
  return api<{ accessToken: string; user: SessionUser }>("/api/auth/login", {
    method: "POST",
    body: JSON.stringify({ username, password }),
  });
}

/**
 * 注册账号。返回令牌后还需要再注册公司。
 */
export function register(input: { username: string; password: string; displayName: string }) {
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
