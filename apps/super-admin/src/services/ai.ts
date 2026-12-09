import { api } from "../api";

export interface AiPrompt {
  code: string;
  name: string;
  content: string;
  updatedAt: string;
}

export interface EvalCall {
  name: string;
  arguments: Record<string, unknown>;
}

export interface EvalRow {
  id: string;
  pass: boolean;
  message: string;
  channel: string;
  role: string;
  reasons: string[];
  calls: EvalCall[];
  reply: string;
}

export interface EvalReport {
  results: EvalRow[];
}

export interface ParsedCase {
  id: string;
  channel: string;
  role: string;
  message: string;
  acceptTools: string[];
  forbidTools?: string[];
  forbidWrites?: boolean;
  skus?: string[];
  notFirst?: string[];
  args?: Record<string, unknown>;
  replyIncludes?: string[];
}

/**
 * 读取全部系统提示词。
 */
export function listPrompts() {
  return api<AiPrompt[]>("/api/ai/prompts");
}

/**
 * 保存一段系统提示词。
 */
export function updatePrompt(code: string, values: { name: string; content: string }) {
  return api<AiPrompt>(`/api/ai/prompts/${code}`, { method: "PATCH", body: JSON.stringify(values) });
}

/**
 * 把 Excel 解析成评测用例。xlsx 是文件的 base64。
 */
export function previewEval(xlsx: string) {
  return api<{ cases: ParsedCase[] }>("/api/ai/eval/preview", {
    method: "POST",
    body: JSON.stringify({ xlsx }),
  });
}

/**
 * 跑一批评测用例。
 */
export function runEval(cases: Record<string, unknown>[]) {
  return api<EvalReport>("/api/ai/eval", { method: "POST", body: JSON.stringify({ cases }) });
}
