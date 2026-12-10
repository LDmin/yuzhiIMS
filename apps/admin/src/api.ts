import { isSuperAdmin, translate, type AppRole } from "@yuzhi/shared";
import { queryClient } from "./query";

export interface SessionUser {
  id: string;
  phone: string;
  role: AppRole;
  displayName: string;
  canQuery: boolean;
  canInbound: boolean;
  canOutbound: boolean;
  canPurchase: boolean;
  canSales: boolean;
  canFinance: boolean;
  canApprove: boolean;
  canAdjust?: boolean;
  canApprovePurchase?: boolean;
  canApproveSales?: boolean;
  canStocktake?: boolean;
  canTransfer?: boolean;
  canManageOrg?: boolean;
  canManageItems?: boolean;
  companyId?: string | null;
  companyName?: string | null;
  companyExpiresAt?: string | null;
  companyGrace?: boolean;
  needsCompany?: boolean;
  warehouseIds?: string[];
}

/**
 * 按浏览器里保存的后台语言读文案。
 */
function t(key: string) {
  const locale = localStorage.getItem("yuzhi_admin_locale") === "en" ? "en" : "zh";
  return translate(locale, key);
}

/**
 * 判断当前用户能否进入业务后台。超级管理员请用平台控制台；此处仅待建公司用户与公司成员。
 */
export function canEnterAdmin(user: SessionUser | null | undefined) {
  if (!user || isSuperAdmin(user.role)) return false;
  if (user.needsCompany) return true;
  return Boolean(
    user.companyId &&
      (user.canInbound ||
        user.canOutbound ||
        user.canPurchase ||
        user.canSales ||
        user.canFinance ||
        user.canAdjust ||
        user.canStocktake ||
        user.canTransfer ||
        user.canManageOrg ||
        user.canManageItems ||
        user.canApprovePurchase ||
        user.canApproveSales ||
        user.canApprove ||
        user.canQuery),
  );
}

/**
 * 登录后默认进入总览；尚未注册公司的用户先去建公司。
 * @returns 登录后要进入的路径
 */
export function adminHome(user?: SessionUser | null) {
  if (user?.needsCompany) return "/company/new";
  return "/";
}

const TOKEN = "yuzhi_admin_token";
const USER = "yuzhi_admin_user";
const AI_CHATS = "yuzhi_admin_ai_chats";

export interface CachedChat<T> {
  id: string;
  serverId?: string;
  title: string;
  updatedAt: number;
  bubbles: T[];
}

/**
 * 读取后台登录令牌。
 */
export function getToken() {
  return localStorage.getItem(TOKEN);
}

/**
 * 读取后台当前登录用户。
 * @returns 已保存的用户；没有会话时为 null
 */
export function currentUser(): SessionUser | null {
  const raw = localStorage.getItem(USER);
  return raw ? (JSON.parse(raw) as SessionUser) : null;
}

/**
 * 保存后台登录令牌和用户。
 * @param token 访问令牌
 * @param user 登录用户
 */
export function setSession(token: string, user: SessionUser) {
  localStorage.setItem(TOKEN, token);
  localStorage.setItem(USER, JSON.stringify(user));
}

/**
 * 读取暂存在浏览器里的后台对话。格式不对时当作没有记录。
 */
export function loadAiChats<T>(): CachedChat<T>[] {
  const raw = localStorage.getItem(AI_CHATS);
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.flatMap((item) => {
      if (!item || typeof item !== "object") return [];
      const row = item as CachedChat<T>;
      if (typeof row.id !== "string" || !Array.isArray(row.bubbles)) return [];
      return [
        {
          id: row.id,
          serverId: typeof row.serverId === "string" ? row.serverId : undefined,
          title: typeof row.title === "string" && row.title.trim() ? row.title.slice(0, 40) : t("common.ai.newChat"),
          updatedAt: typeof row.updatedAt === "number" ? row.updatedAt : 0,
          bubbles: row.bubbles,
        },
      ];
    });
  } catch {
    return [];
  }
}

/**
 * 把后台对话写进浏览器。空间不够时只保留最近几段。
 * @param chats 当前会话列表
 */
export function saveAiChats<T>(chats: CachedChat<T>[]) {
  if (!localStorage.getItem(TOKEN)) return;
  const payload = JSON.stringify(chats.slice(0, 20));
  try {
    localStorage.setItem(AI_CHATS, payload);
  } catch {
    try {
      localStorage.setItem(AI_CHATS, JSON.stringify(chats.slice(0, 5)));
    } catch {
      localStorage.removeItem(AI_CHATS);
    }
  }
}

/**
 * 清除后台登录会话，并清掉暂存的 AI 对话。
 */
export function clearSession() {
  localStorage.removeItem(TOKEN);
  localStorage.removeItem(USER);
  localStorage.removeItem(AI_CHATS);
}

/**
 * 请求后台接口。自动带上令牌；401 时清会话并回到登录页。
 * @param path 以 /api 开头的路径
 * @param options fetch 选项，body 会按 JSON 发送
 * @returns 响应 JSON
 */
export async function api<T>(path: string, options: RequestInit = {}): Promise<T> {
  const headers = new Headers(options.headers);
  if (options.body) headers.set("Content-Type", "application/json");
  const token = getToken();
  if (token) headers.set("Authorization", `Bearer ${token}`);
  const response = await fetch(path, { ...options, headers });
  const data = await response.json().catch(() => ({}));
  if (response.status === 401 && !path.endsWith("/auth/login") && !path.endsWith("/auth/sso/exchange")) {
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

/**
 * 把数量格式化成中文数字，空值显示为破折号。
 * @param value 数量
 * @param digits 最多保留的小数位，默认 2
 * @returns 展示用文本
 */
export type ChatStreamEvent =
  | { type: "conversation"; conversationId: string }
  | { type: "delta"; text: string }
  | {
      type: "tool";
      id: string;
      name: string;
      status: "running" | "ok" | "error";
      result?: { docNo?: string; error?: string; sku?: string; fileId?: string; filename?: string; lineCount?: number };
    }
  | {
      type: "done";
      usage?: { promptTokens: number; completionTokens: number; costUsd: number | null };
    }
  | { type: "error"; message: string };

/**
 * 读取一条 SSE 响应，并把每个 data 事件交给回调。
 * HTTP 错误仍按 JSON 处理；401 会清掉后台会话。
 * @param path 以 /api 开头的路径
 * @param body 请求 JSON
 * @param signal 取消请求
 * @param onEvent 每收到一个事件调用一次
 */
export async function postEventStream(
  path: string,
  body: unknown,
  signal: AbortSignal,
  onEvent: (event: ChatStreamEvent) => void,
) {
  const headers = new Headers({ "Content-Type": "application/json", Accept: "text/event-stream" });
  const token = getToken();
  if (token) headers.set("Authorization", `Bearer ${token}`);
  const response = await fetch(path, { method: "POST", headers, body: JSON.stringify(body), signal });
  if (response.status === 401) {
    clearSession();
    queryClient.clear();
    if (!window.location.pathname.startsWith("/login")) window.location.href = "/login";
  }
  if (!response.ok || !response.body) {
    const data = await response.json().catch(() => ({}));
    const message = (data as { message?: string | string[] }).message;
    throw new Error(Array.isArray(message) ? message.join("；") : message || t("common.requestFailed"));
  }
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const chunks = buffer.split("\n\n");
    buffer = chunks.pop() ?? "";
    for (const chunk of chunks) {
      const data = chunk
        .split("\n")
        .filter((line) => line.startsWith("data:"))
        .map((line) => line.slice(5).trimStart())
        .join("\n");
      if (!data) continue;
      onEvent(JSON.parse(data) as ChatStreamEvent);
    }
  }
}

/**
 * 带登录令牌下载生成的文件。
 * @param path 以 /api 开头的路径
 * @param filename 保存时使用的文件名
 */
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

export function qty(value: number | null | undefined, digits = 2) {
  if (value == null || !Number.isFinite(value)) return "—";
  return value.toLocaleString("zh-CN", { maximumFractionDigits: digits });
}

/**
 * 把金额格式化成两位小数。
 * @param value 金额
 * @returns 展示用文本
 */
export function money(value: number | null | undefined) {
  return qty(value, 2);
}
