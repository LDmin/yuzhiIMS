import { ADMIN_TOOL_NAMES } from "@yuzhi/shared";
import { EvalCase } from "./cases";

const TOOLS = new Set<string>(ADMIN_TOOL_NAMES);
const CHANNELS = new Set(["admin", "portal"]);
const ROLES = new Set(["admin", "viewer", "super_admin"]);
const FIELDS = new Set(["id", "channel", "role", "message", "acceptTools", "forbidTools", "forbidWrites", "skus", "args", "notFirst", "replyIncludes"]);
const MAX_CASES = 20;

/**
 * 读取上传的评测文件。支持 `{ cases: [...] }` 或直接的用例数组。
 * @param body 已解析的 JSON
 * @returns 通过校验的用例
 */
export function parseEvalFile(body: unknown): EvalCase[] {
  const list = unwrap(body);
  if (!list) throw new Error("评测文件需要是 { \"cases\": [ ... ] }，或直接是用例数组");
  if (!list.length) throw new Error("评测文件里没有用例");
  if (list.length > MAX_CASES) throw new Error(`一次最多 ${MAX_CASES} 条用例`);
  const errors: string[] = [];
  const ids = new Set<string>();
  const cases: EvalCase[] = [];
  list.forEach((item, index) => {
    const parsed = parseCase(item, index + 1, ids, errors);
    if (parsed) cases.push(parsed);
  });
  if (errors.length) throw new Error(errors.join("\n"));
  return cases;
}

/**
 * 从文件根上取出用例数组。
 * @param body 文件 JSON
 * @returns 用例数组；格式不对时为 null
 */
function unwrap(body: unknown): unknown[] | null {
  if (Array.isArray(body)) return body;
  if (!body || typeof body !== "object" || !("cases" in body)) return null;
  const cases = (body as { cases?: unknown }).cases;
  return Array.isArray(cases) ? cases : null;
}

/**
 * 校验一条用例。字段不认识、工具名不存在或参数不是普通 JSON 时记入错误。
 * @param item 原始对象
 * @param index 从 1 开始的序号
 * @param ids 已经用过的编号
 * @param errors 累计错误
 * @returns 合法用例；该条有错误时为空
 */
function parseCase(item: unknown, index: number, ids: Set<string>, errors: string[]): EvalCase | null {
  const where = `第 ${index} 条`;
  if (!item || typeof item !== "object" || Array.isArray(item)) {
    errors.push(`${where}不是对象`);
    return null;
  }
  const row = item as Record<string, unknown>;
  for (const key of Object.keys(row)) {
    if (!FIELDS.has(key)) errors.push(`${where}有无法识别的字段 ${key}`);
  }
  const id = readId(row.id, where, ids, errors);
  const channel = readEnum(row.channel, CHANNELS, where, "channel", errors);
  const role = readEnum(row.role, ROLES, where, "role", errors);
  const message = typeof row.message === "string" ? row.message.trim() : "";
  if (!message || message.length > 2_000) errors.push(`${where}的 message 需要是 1 到 2000 字`);
  const acceptTools = readTools(row.acceptTools, where, "acceptTools", errors, true);
  const forbidTools = readTools(row.forbidTools, where, "forbidTools", errors, false);
  const notFirst = readTools(row.notFirst, where, "notFirst", errors, false);
  let forbidWrites: boolean | undefined;
  if (row.forbidWrites != null && typeof row.forbidWrites !== "boolean") errors.push(`${where}的 forbidWrites 只能是 true 或 false`);
  else if (typeof row.forbidWrites === "boolean") forbidWrites = row.forbidWrites;
  const skus = readSkus(row.skus, where, errors);
  const args = readArgs(row.args, where, errors);
  const replyIncludes = readPhrases(row.replyIncludes, where, errors);
  if (errors.some((error) => error.startsWith(where))) return null;
  if (!id || !channel || !role || !acceptTools) return null;
  const testCase: EvalCase = {
    id,
    channel: channel as EvalCase["channel"],
    role: role as EvalCase["role"],
    message,
    acceptTools,
  };
  if (forbidTools?.length) testCase.forbidTools = forbidTools;
  if (forbidWrites != null) testCase.forbidWrites = forbidWrites;
  if (skus?.length) testCase.skus = skus;
  if (args) testCase.args = args;
  if (notFirst?.length) testCase.notFirst = notFirst;
  if (replyIncludes?.length) testCase.replyIncludes = replyIncludes;
  return testCase;
}

/**
 * 读取用例编号。同一文件里不能重复。
 * @param value 原始值
 * @param where 位置说明
 * @param ids 已出现的编号
 * @param errors 累计错误
 * @returns 编号；不合法时为空
 */
function readId(value: unknown, where: string, ids: Set<string>, errors: string[]) {
  const id = typeof value === "string" ? value.trim() : "";
  if (!id) {
    errors.push(`${where}的 id 不能为空`);
    return "";
  }
  if (id.length > 64) {
    errors.push(`${where}的 id 最长 64 个字符`);
    return "";
  }
  if (ids.has(id)) errors.push(`${where}的 id ${id} 重复了`);
  ids.add(id);
  return id;
}

/**
 * 读取固定取值的字符串字段。
 * @param value 原始值
 * @param allowed 允许的取值
 * @param where 位置说明
 * @param field 字段名
 * @param errors 累计错误
 * @returns 合法取值；否则为空
 */
function readEnum(value: unknown, allowed: Set<string>, where: string, field: string, errors: string[]) {
  if (typeof value !== "string" || !allowed.has(value)) {
    errors.push(`${where}的 ${field} 不在允许范围内`);
    return "";
  }
  return value;
}

/**
 * 读取工具名列表。名字必须是系统里存在的工具。
 * @param value 原始值
 * @param where 位置说明
 * @param field 字段名
 * @param errors 累计错误
 * @param required 是否必须出现
 * @returns 工具名；字段缺失且非必填时为空数组
 */
function readTools(value: unknown, where: string, field: string, errors: string[], required: boolean) {
  if (value == null && !required) return [];
  if (!Array.isArray(value) || value.some((item) => typeof item !== "string")) {
    errors.push(`${where}的 ${field} 需要是字符串数组`);
    return null;
  }
  const unknown = value.filter((item) => !TOOLS.has(item));
  if (unknown.length) errors.push(`${where}的 ${field} 含有不存在的工具 ${unknown.join("、")}`);
  return value;
}

/**
 * 读取必须出现的 SKU 列表。
 * @param value 原始值
 * @param where 位置说明
 * @param errors 累计错误
 * @returns SKU；未提供时为空数组
 */
function readSkus(value: unknown, where: string, errors: string[]) {
  if (value == null) return [];
  if (!Array.isArray(value) || value.length > 20 || value.some((item) => typeof item !== "string" || !item.trim() || item.length > 40)) {
    errors.push(`${where}的 skus 需要是最多 20 个编码`);
    return null;
  }
  return value.map((item) => item.trim());
}

/**
 * 读取回复里至少要出现的文字。命中任意一段即可。
 * @param value 原始值
 * @param where 位置说明
 * @param errors 累计错误
 * @returns 文字片段；未提供时为空数组
 */
function readPhrases(value: unknown, where: string, errors: string[]) {
  if (value == null) return [];
  if (!Array.isArray(value) || value.length > 10 || value.some((item) => typeof item !== "string" || !item.trim() || item.trim().length > 40)) {
    errors.push(`${where}的 replyIncludes 需要是最多 10 段文字，每段不超过 40 字`);
    return null;
  }
  return value.map((item) => item.trim());
}

/**
 * 读取期望参数。只接受普通 JSON，避免文件里夹脚本或过深的结构。
 * @param value 原始值
 * @param where 位置说明
 * @param errors 累计错误
 * @returns 参数对象；未提供时为空
 */
function readArgs(value: unknown, where: string, errors: string[]) {
  if (value == null) return undefined;
  if (!plainObject(value, 0)) {
    errors.push(`${where}的 args 只能是普通 JSON 对象`);
    return undefined;
  }
  if (JSON.stringify(value).length > 2_000) errors.push(`${where}的 args 过长`);
  return value;
}

/**
 * 判断值是不是有限深度的普通 JSON。
 * @param value 待检查的值
 * @param depth 当前深度
 * @returns 可接受时为 true
 */
function plainObject(value: unknown, depth: number): value is Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value) || depth > 4) return false;
  const entries = Object.entries(value);
  if (entries.length > 20) return false;
  return entries.every(([, item]) => plainValue(item, depth + 1));
}

/**
 * 判断 JSON 值是否在允许的类型和深度内。
 * @param value 待检查的值
 * @param depth 当前深度
 * @returns 可接受时为 true
 */
function plainValue(value: unknown, depth: number): boolean {
  if (value == null || typeof value === "string" || typeof value === "boolean") return true;
  if (typeof value === "number") return Number.isFinite(value);
  if (Array.isArray(value)) return depth <= 4 && value.length <= 40 && value.every((item) => plainValue(item, depth + 1));
  return plainObject(value, depth);
}
