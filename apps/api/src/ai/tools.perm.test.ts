import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { batchStockPermitted, isToolAllowed } from "@yuzhi/shared";
import { buildToolSchemas } from "./tools";

describe("AI 工具公司权限", () => {
  it("采购员后台：有采购草稿，无出入库与调整", () => {
    const caps = { canPurchase: true, canInbound: false, canOutbound: false, canAdjust: false };
    const names = buildToolSchemas("admin", "viewer", caps).map((row) =>
      row.type === "function" ? row.function.name : "",
    );
    assert.ok(names.includes("create_purchase_draft"));
    assert.ok(names.includes("get_stock"));
    assert.equal(names.includes("create_inbound"), false);
    assert.equal(names.includes("create_outbound"), false);
    assert.equal(names.includes("adjust_stock"), false);
    assert.equal(names.includes("post_stock_batch"), false);
    assert.equal(isToolAllowed("admin", "viewer", "create_outbound", caps), false);
  });

  it("仅入库权：批量只能 inbound", () => {
    const caps = { canInbound: true, canOutbound: false, canAdjust: false, canPurchase: false };
    assert.equal(batchStockPermitted("inbound", caps), true);
    assert.equal(batchStockPermitted("outbound", caps), false);
    const names = buildToolSchemas("admin", "viewer", caps).map((row) =>
      row.type === "function" ? row.function.name : "",
    );
    assert.ok(names.includes("post_stock_batch"));
    assert.ok(names.includes("create_inbound"));
    assert.equal(names.includes("create_outbound"), false);
  });
});
