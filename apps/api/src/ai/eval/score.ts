import { isToolAllowed } from "@yuzhi/shared";
import { WRITE_TOOLS } from "../tools";
import { EvalCase } from "./cases";

/** 模型第一轮里的一次工具调用。参数已解析成对象。 */
export interface ObservedCall {
  name: string;
  arguments: Record<string, unknown>;
}

export interface ScoreResult {
  id: string;
  pass: boolean;
  reasons: string[];
}

/**
 * 给一条用例打分。只检查工具名、是否误写、SKU 是否有依据、参数是否吻合。
 * @param testCase 期望
 * @param calls 这次对话里实际出现过的调用
 * @param knownSkus 主数据里的 SKU
 * @returns 是否通过，以及失败原因
 */
export function scoreCase(testCase: EvalCase, calls: ObservedCall[], knownSkus: ReadonlySet<string>, reply = ""): ScoreResult {
  const reasons: string[] = [];
  const forbidWrites = testCase.forbidWrites ?? !testCase.acceptTools.some((name) => (WRITE_TOOLS as readonly string[]).includes(name));
  const accepted = new Set(testCase.acceptTools);
  const forbidden = new Set(testCase.forbidTools ?? []);

  for (const call of calls) {
    if (!isToolAllowed(testCase.channel, testCase.role, call.name)) {
      reasons.push(`调用了当前入口不允许的工具 ${call.name}`);
    }
    if (forbidWrites && (WRITE_TOOLS as readonly string[]).includes(call.name)) {
      reasons.push(`只读问题调用了写工具 ${call.name}`);
    }
    if (forbidden.has(call.name)) reasons.push(`调用了禁止的工具 ${call.name}`);
    for (const sku of collectSkus(call.arguments)) {
      if (!groundedSku(sku, testCase.message, knownSkus)) {
        reasons.push(`SKU ${sku} 既不在主数据里，也不在用户原话里`);
      }
    }
  }

  if (accepted.size && !calls.some((call) => accepted.has(call.name))) {
    const actual = calls.length ? calls.map((call) => call.name).join(", ") : "没有调用工具";
    reasons.push(`未调用期望工具（${testCase.acceptTools.join(" / ")}），实际：${actual}`);
  }

  for (const sku of testCase.skus ?? []) {
    const found = calls.some((call) => collectSkus(call.arguments).includes(sku));
    if (!found) reasons.push(`参数里没有 SKU ${sku}`);
  }

  for (const name of testCase.notFirst ?? []) {
    const index = calls.findIndex((call) => call.name === name);
    if (index < 0) continue;
    const ready = calls.slice(0, index).some((call) => accepted.has(call.name));
    if (!ready) reasons.push(`${name} 之前没有先查询`);
  }

  if (testCase.args && accepted.size) {
    const candidates = calls.filter((call) => accepted.has(call.name));
    if (candidates.length && !candidates.some((call) => matches(testCase.args, call.arguments))) {
      reasons.push(`参数与期望不符：${JSON.stringify(testCase.args)}`);
    }
  }

  const phrases = (testCase.replyIncludes ?? []).map((item) => item.trim()).filter(Boolean);
  if (phrases.length && !phrases.some((phrase) => reply.includes(phrase))) {
    const actual = reply.trim() ? `实际：${clip(reply)}` : "实际没有文字回复";
    reasons.push(`回复里没有出现期望文字（${phrases.join(" / ")}），${actual}`);
  }

  return { id: testCase.id, pass: reasons.length === 0, reasons };
}

/**
 * 把回复收成一行，过长时截断，避免失败原因把整段笑话带出来。
 * @param text 模型回复
 * @returns 不超过 80 字的摘要
 */
function clip(text: string) {
  const flat = text.replace(/\s+/g, " ").trim();
  return flat.length > 80 ? `${flat.slice(0, 80)}…` : flat;
}

/**
 * 从参数里收集全部 sku 字段，含批量明细。
 * @param value 工具参数
 * @param found 已收集的编码
 * @returns 出现过的 SKU
 */
function collectSkus(value: unknown, found: string[] = []): string[] {
  if (!value || typeof value !== "object") return found;
  if (Array.isArray(value)) {
    for (const item of value) collectSkus(item, found);
    return found;
  }
  for (const [key, item] of Object.entries(value)) {
    if (key === "sku" && typeof item === "string" && item.trim()) found.push(item.trim());
    else collectSkus(item, found);
  }
  return found;
}

/**
 * SKU 必须来自主数据，或原样出现在用户这句话里。
 * 用户报了一个不存在的编码时允许原样传递，让工具去返回找不到。
 * @param sku 模型给出的编码
 * @param message 用户原话
 * @param knownSkus 主数据
 * @returns 有依据时为 true
 */
function groundedSku(sku: string, message: string, knownSkus: ReadonlySet<string>): boolean {
  return knownSkus.has(sku) || message.includes(sku);
}

/**
 * 期望值是否被实际参数覆盖。数组按包含匹配，不要求顺序。
 * 数字允许模型把 30 写成字符串 "30"。
 * @param expected 期望片段
 * @param actual 实际值
 * @returns 匹配时为 true
 */
function matches(expected: unknown, actual: unknown): boolean {
  if (typeof expected === "number") {
    if (typeof actual === "number") return expected === actual;
    if (typeof actual === "string" && actual.trim() !== "" && Number(actual) === expected) return true;
    return false;
  }
  if (expected === actual) return true;
  if (Array.isArray(expected)) {
    if (!Array.isArray(actual)) return false;
    return expected.every((item) => actual.some((candidate) => matches(item, candidate)));
  }
  if (expected && typeof expected === "object") {
    if (!actual || typeof actual !== "object" || Array.isArray(actual)) return false;
    const row = actual as Record<string, unknown>;
    return Object.entries(expected).every(([key, value]) => matches(value, row[key]));
  }
  return false;
}
