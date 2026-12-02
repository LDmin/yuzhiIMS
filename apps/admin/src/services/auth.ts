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
 * 签发进入前台的一次性地址。
 */
export function openPortal() {
  return api<{ portalUrl: string }>("/api/auth/sso/portal", { method: "POST" });
}
