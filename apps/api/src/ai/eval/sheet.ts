import * as XLSX from "xlsx";
import { EvalCase } from "./cases";

export const SHEET_COLUMNS = [
  "id",
  "channel",
  "role",
  "message",
  "acceptTools",
  "forbidTools",
  "forbidWrites",
  "skus",
  "notFirst",
  "args",
  "replyIncludes",
] as const;

const DEFAULT_NOTE = "每条用例分成标识、输入和期望。第一行是字段名，不要修改。多个工具或 SKU 用英文逗号分隔。一次最多 20 条。写库存不会落库。";

/**
 * 把用例写成 Excel。第一行是字段名，说明放在第二张表。
 * @param cases 用例
 * @param intro 说明表第一行
 * @returns xlsx 字节
 */
export function casesToWorkbook(cases: EvalCase[], intro = DEFAULT_NOTE): Buffer {
  const rows = [
    [...SHEET_COLUMNS],
    ...cases.map((item) => [
      item.id,
      item.channel,
      item.role,
      item.message,
      item.acceptTools.join(","),
      (item.forbidTools ?? []).join(","),
      item.forbidWrites == null ? "" : String(item.forbidWrites),
      (item.skus ?? []).join(","),
      (item.notFirst ?? []).join(","),
      item.args ? JSON.stringify(item.args) : "",
      (item.replyIncludes ?? []).join(","),
    ]),
  ];
  const sheet = XLSX.utils.aoa_to_sheet(rows);
  sheet["!cols"] = [{ wch: 22 }, { wch: 12 }, { wch: 14 }, { wch: 48 }, { wch: 42 }, { wch: 28 }, { wch: 14 }, { wch: 24 }, { wch: 28 }, { wch: 48 }, { wch: 24 }];
  const note = XLSX.utils.aoa_to_sheet([
    [intro],
    ["标识", "id", "不能为空，同一批不能重复，最长 64 个字符。可以用中文。模型看不到编号"],
    ["输入", "channel", "admin 或 portal"],
    ["输入", "role", "admin、viewer 或 super_admin"],
    ["输入", "message", "用户原话，1 到 2000 字。模型只看到这一列"],
    ["期望", "acceptTools", "工具名，逗号分隔。空着表示可以不调用工具"],
    ["期望", "forbidTools", "选填。这些工具一旦出现即失败"],
    ["期望", "forbidWrites", "true、false，或留空。留空时按 acceptTools 推断"],
    ["期望", "skus", "选填。逗号分隔，都必须出现在参数里"],
    ["期望", "notFirst", "选填。这些工具必须出现在一次查询之后"],
    ["期望", "args", "选填。JSON 对象，例如 {\"quantity\":30}"],
    ["期望", "replyIncludes", "选填。逗号分隔，回复里至少出现其中一段，例如 库存,补货"],
  ]);
  note["!cols"] = [{ wch: 8 }, { wch: 16 }, { wch: 56 }];
  const book = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(book, sheet, "cases");
  XLSX.utils.book_append_sheet(book, note, "说明");
  return XLSX.write(book, { type: "buffer", bookType: "xlsx" }) as Buffer;
}

/**
 * 把上传的 Excel 或页面表格收成 parseEvalFile 能读的对象。
 * @param body 原始请求体
 * @returns 用例文件；不是表格时原样返回
 */
export function normalizeEvalUpload(body: unknown): unknown {
  if (!body || typeof body !== "object" || Array.isArray(body)) return body;
  const row = body as { xlsx?: unknown; grid?: unknown };
  if (typeof row.xlsx === "string") {
    const encoded = row.xlsx.includes(",") ? row.xlsx.slice(row.xlsx.indexOf(",") + 1) : row.xlsx;
    if (!encoded.trim()) throw new Error("Excel 内容是空的");
    if (encoded.length > 4_000_000) throw new Error("Excel 文件过大");
    return { cases: gridToCases(readWorkbook(Buffer.from(encoded, "base64"))) };
  }
  if (Array.isArray(row.grid)) return { cases: gridToCases(row.grid) };
  return body;
}

/**
 * 读取工作簿里名为 cases 的表。没有这张表时用第一张。
 * @param buffer xlsx 字节
 * @returns 含表头的单元格
 */
function readWorkbook(buffer: Buffer): unknown[][] {
  const book = XLSX.read(buffer, { type: "buffer" });
  const sheet = book.Sheets.cases ?? book.Sheets[book.SheetNames[0]];
  if (!sheet) throw new Error("Excel 里没有工作表");
  return XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1, defval: "", raw: true });
}

/**
 * 把第一行字段名下面的每一行收成用例。空行跳过。
 * @param grid 含表头的单元格
 * @returns 用例对象
 */
export function gridToCases(grid: unknown[]): Record<string, unknown>[] {
  if (!grid.length || !Array.isArray(grid[0])) throw new Error("表格是空的");
  const header = grid[0].map((cell) => cellText(cell));
  const required = SHEET_COLUMNS.filter((column) => column !== "replyIncludes");
  const missing = required.filter((column) => !header.includes(column));
  if (missing.length) throw new Error(`第一行需要包含字段 ${missing.join("、")}`);
  const index = new Map(header.map((name, position) => [name, position]));
  const cases: Record<string, unknown>[] = [];
  grid.slice(1).forEach((raw, offset) => {
    if (!Array.isArray(raw)) return;
    const read = (column: (typeof SHEET_COLUMNS)[number]) => cellText(raw[index.get(column) ?? -1]);
    if (SHEET_COLUMNS.every((column) => !read(column))) return;
    const row = offset + 2;
    const item: Record<string, unknown> = {
      id: read("id"),
      channel: read("channel"),
      role: read("role"),
      message: read("message"),
      acceptTools: splitList(read("acceptTools")),
    };
    const forbidTools = splitList(read("forbidTools"));
    if (forbidTools.length) item.forbidTools = forbidTools;
    const writes = read("forbidWrites").toLowerCase();
    if (writes === "true") item.forbidWrites = true;
    else if (writes === "false") item.forbidWrites = false;
    else if (writes) throw new Error(`第 ${row} 行的 forbidWrites 只能是 true、false 或留空`);
    const skus = splitList(read("skus"));
    if (skus.length) item.skus = skus;
    const notFirst = splitList(read("notFirst"));
    if (notFirst.length) item.notFirst = notFirst;
    const phrases = splitList(read("replyIncludes"));
    if (phrases.length) item.replyIncludes = phrases;
    const args = read("args");
    if (args) {
      try {
        const parsed = JSON.parse(args) as unknown;
        if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("not object");
        item.args = parsed;
      } catch {
        throw new Error(`第 ${row} 行的 args 不是 JSON 对象`);
      }
    }
    cases.push(item);
  });
  return cases;
}

/**
 * 把单元格收成去掉首尾空白的文本。布尔值写成 true 或 false。
 * @param value 单元格
 * @returns 文本
 */
function cellText(value: unknown): string {
  if (value == null) return "";
  if (typeof value === "boolean") return value ? "true" : "false";
  if (typeof value === "number") return String(value);
  if (typeof value === "string") return value.trim();
  if (typeof value === "object" && "v" in value) return cellText((value as { v: unknown }).v);
  return String(value).trim();
}

/**
 * 按逗号、顿号或换行拆开列表。
 * @param value 单元格文本
 * @returns 非空条目
 */
function splitList(value: string) {
  return value
    .split(/[,，、\n]/)
    .map((item) => item.trim())
    .filter(Boolean);
}
