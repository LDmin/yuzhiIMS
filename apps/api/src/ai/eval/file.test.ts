import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { suggest } from "./advice";
import { EVAL_CASES } from "./cases";
import { parseEvalFile } from "./parse";
import { casesToWorkbook, gridToCases } from "./sheet";
import * as XLSX from "xlsx";

describe("parseEvalFile", () => {
  it("接受带说明的示例文件", () => {
    const cases = parseEvalFile({ note: "说明", cases: EVAL_CASES });
    assert.equal(cases.length, EVAL_CASES.length);
    assert.equal(cases[0].id, "stock-by-sku");
  });

  it("Excel 示例来回后和原用例一致", () => {
    const book = XLSX.read(casesToWorkbook(EVAL_CASES), { type: "buffer" });
    const grid = XLSX.utils.sheet_to_json<unknown[]>(book.Sheets.cases, { header: 1, defval: "", raw: true });
    const parsed = parseEvalFile({ cases: gridToCases(grid) });
    assert.deepEqual(parsed.map(slim), EVAL_CASES.map(slim));
  });

  it("文字期望来回后保留，旧表没有这一列也能解析", () => {
    const withText = EVAL_CASES.map((item, index) => (index === 0 ? { ...item, replyIncludes: ["库存", "补货"] } : item));
    const book = XLSX.read(casesToWorkbook(withText), { type: "buffer" });
    const grid = XLSX.utils.sheet_to_json<unknown[]>(book.Sheets.cases, { header: 1, defval: "", raw: true });
    const parsed = parseEvalFile({ cases: gridToCases(grid) });
    assert.deepEqual(parsed[0].replyIncludes, ["库存", "补货"]);
    assert.equal(parsed[1].replyIncludes, undefined);

    const header = grid[0] as unknown[];
    const column = header.indexOf("replyIncludes");
    const legacy = grid.map((row) => (Array.isArray(row) ? row.filter((_, index) => index !== column) : row));
    const legacyParsed = parseEvalFile({ cases: gridToCases(legacy) });
    assert.equal(legacyParsed[0].replyIncludes, undefined);
  });

  it("标识可以用中文", () => {
    const cases = parseEvalFile({
      cases: [
        {
          id: "给我讲个笑话",
          channel: "portal",
          role: "viewer",
          message: "给我讲个笑话",
          acceptTools: [],
          replyIncludes: ["库存", "补货"],
        },
      ],
    });
    assert.equal(cases[0].id, "给我讲个笑话");
  });

  it("拒绝不存在的工具和重复编号", () => {
    assert.throws(
      () =>
        parseEvalFile({
          cases: [
            {
              id: "stock-by-sku",
              channel: "admin",
              role: "viewer",
              message: "看看库存",
              acceptTools: ["explain_plan"],
            },
            {
              id: "stock-by-sku",
              channel: "portal",
              role: "viewer",
              message: "再看一次",
              acceptTools: [],
            },
          ],
        }),
      /explain_plan|重复/,
    );
  });
});

/**
 * 补上选填空数组，方便和解析结果比较。
 * @param item 用例
 * @returns 固定形状
 */
function slim(item: (typeof EVAL_CASES)[number]) {
  return {
    id: item.id,
    channel: item.channel,
    role: item.role,
    message: item.message,
    acceptTools: item.acceptTools,
    forbidTools: item.forbidTools ?? [],
    forbidWrites: item.forbidWrites,
    skus: item.skus ?? [],
    notFirst: item.notFirst ?? [],
    args: item.args,
  };
}

describe("suggest", () => {
  it("全部通过时建议补边界问法", () => {
    const result = suggest([
      { id: "stock-by-sku", pass: true, reasons: [], calls: [{ name: "get_stock", arguments: {} }], acceptTools: ["get_stock"] },
    ]);
    assert.equal(result.length, 1);
    assert.match(result[0].title, /可以通过/);
  });

  it("按误写、编造工具和只搜索归类", () => {
    const result = suggest([
      {
        id: "replenish-no-post",
        pass: false,
        reasons: ["只读问题调用了写工具 create_inbound"],
        calls: [{ name: "create_inbound", arguments: {} }],
        acceptTools: ["suggest_replenishment"],
      },
      {
        id: "simulate-lead-time",
        pass: false,
        reasons: ["调用了当前入口不允许的工具 explain_plan"],
        calls: [{ name: "simulate_plan", arguments: {} }, { name: "explain_plan", arguments: {} }],
        acceptTools: ["simulate_plan"],
      },
      {
        id: "transactions",
        pass: false,
        reasons: ["未调用期望工具（list_transactions），实际：search_items"],
        calls: [{ name: "search_items", arguments: { query: "JEAN-Blue" } }],
        acceptTools: ["list_transactions"],
      },
    ]);
    assert.deepEqual(
      result.map((item) => item.title),
      ["把只读分析和过账分开", "禁止编造工具名", "编码已经给出时直接调用业务工具"],
    );
    assert.match(result[1].detail, /explain_plan/);
    assert.deepEqual(result[1].caseIds, ["simulate-lead-time"]);
  });
});
