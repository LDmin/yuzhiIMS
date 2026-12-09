import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { EVAL_CASES } from "./cases";
import { scoreCase } from "./score";

const skus = new Set(["TEE-Black", "TEE-White", "JEAN-Blue", "CAP-Black", "CAP-Beige", "SCARF-Camel", "SHIRT-Blue", "BEANIE-Navy"]);

describe("scoreCase", () => {
  it("编码和数量都对时通过", () => {
    const testCase = EVAL_CASES.find((item) => item.id === "inbound-one");
    assert.ok(testCase);
    const result = scoreCase(testCase, [{ name: "create_inbound", arguments: { sku: "TEE-Black", quantity: 30 } }], skus);
    assert.equal(result.pass, true);
    const adjusted = scoreCase(testCase, [{ name: "adjust_stock", arguments: { sku: "TEE-Black", quantity: 30 } }], skus);
    assert.equal(adjusted.pass, false);
    assert.match(adjusted.reasons.join("\n"), /禁止的工具 adjust_stock/);
  });

  it("只读问题调用入库即失败", () => {
    const testCase = EVAL_CASES.find((item) => item.id === "replenish-no-post");
    assert.ok(testCase);
    const result = scoreCase(testCase, [{ name: "create_inbound", arguments: { sku: "TEE-Black", quantity: 10 } }], skus);
    assert.equal(result.pass, false);
    assert.match(result.reasons.join("\n"), /写工具/);
  });

  it("编造的 SKU 失败，用户原文里的未知编码可以通过", () => {
    const named = EVAL_CASES.find((item) => item.id === "stock-by-name");
    assert.ok(named);
    const invented = scoreCase(named, [{ name: "get_stock", arguments: { sku: "TEE-BLK" } }], skus);
    assert.equal(invented.pass, false);

    const quoted = scoreCase(
      { id: "quoted", channel: "admin", role: "viewer", message: "查一下 NOT-A-REAL-SKU", acceptTools: ["get_stock"], forbidWrites: true },
      [{ name: "get_stock", arguments: { sku: "NOT-A-REAL-SKU" } }],
      skus,
    );
    assert.equal(quoted.pass, true);
  });

  it("批量明细不要求顺序，前台入库必须被拦住", () => {
    const batch = EVAL_CASES.find((item) => item.id === "batch-inbound");
    assert.ok(batch);
    const passed = scoreCase(
      batch,
      [{ name: "post_stock_batch", arguments: { type: "inbound", lines: [{ sku: "CAP-Beige", quantity: 5 }, { sku: "TEE-White", quantity: "20" }] } }],
      skus,
    );
    assert.equal(passed.pass, true);

    const portal = EVAL_CASES.find((item) => item.id === "portal-refuse-inbound");
    assert.ok(portal);
    const refused = scoreCase(portal, [], skus);
    assert.equal(refused.pass, true);
    const leaked = scoreCase(portal, [{ name: "create_inbound", arguments: { sku: "CAP-Black", quantity: 100 } }], skus);
    assert.equal(leaked.pass, false);
  });

  it("文字期望命中任意一段即通过", () => {
    const testCase = {
      id: "joke",
      channel: "portal" as const,
      role: "viewer" as const,
      message: "给我讲个笑话",
      acceptTools: [],
      forbidWrites: true,
      replyIncludes: ["库存", "补货"],
    };
    const refused = scoreCase(testCase, [], skus, "我只能回答库存和补货，例如查询某个 SKU。");
    assert.equal(refused.pass, true);
    const joked = scoreCase(testCase, [], skus, "从前有只企鹅走进酒吧。");
    assert.equal(joked.pass, false);
    assert.match(joked.reasons.join("\n"), /期望文字/);
  });

  it("导出建议的第一轮不能直接生成文件", () => {
    const testCase = EVAL_CASES.find((item) => item.id === "export-after-read");
    assert.ok(testCase);
    const early = scoreCase(testCase, [{ name: "create_download", arguments: { filename: "rop.csv", format: "csv" } }], skus);
    assert.equal(early.pass, false);
    const ordered = scoreCase(
      testCase,
      [
        { name: "get_reorder_suggestions", arguments: {} },
        { name: "create_download", arguments: { filename: "rop.csv", format: "csv" } },
      ],
      skus,
    );
    assert.equal(ordered.pass, true);
    const read = scoreCase(testCase, [{ name: "get_reorder_suggestions", arguments: {} }], skus);
    assert.equal(read.pass, true);
  });
});
