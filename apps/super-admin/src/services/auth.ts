import { api, type SessionUser } from "../api";

/**
 * 平台管理登录（手机号）。
 */
export function login(phone: string, password: string) {
  return api<{ accessToken: string; user: SessionUser }>("/api/auth/login", {
    method: "POST",
    body: JSON.stringify({ phone, password }),
  });
}

/**
 * 以指定业务人员身份打开业务后台（一次性 SSO 地址）。
 */
export function issueAdminSso(userId: string) {
  return api<{ ticket: string; adminUrl: string }>("/api/auth/sso/admin", {
    method: "POST",
    body: JSON.stringify({ userId }),
  });
}
