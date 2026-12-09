import { AiChannel, AppRole } from "@yuzhi/shared";

/**
 * 一条评测题。写库存的调用只记录，不落库。
 */
export interface EvalCase {
  id: string;
  channel: AiChannel;
  role: AppRole;
  message: string;
  /** 整段轨迹里至少要出现其中之一。空数组表示可以只回复文字。 */
  acceptTools: string[];
  /** 这些工具一旦出现即失败。 */
  forbidTools?: string[];
  /** 为 true 时，任何写库存工具都失败。期望写操作的题目保持 false。 */
  forbidWrites?: boolean;
  /** 这些 SKU 都必须出现在某一轮参数里。 */
  skus?: string[];
  /** 至少一次被接受的调用，参数要包含这些字段。数组不要求顺序。 */
  args?: Record<string, unknown>;
  /** 这些工具不能出现在任何一次查询之前。 */
  notFirst?: string[];
  /** 回复里至少要出现其中一段。不填表示不检查文字。 */
  replyIncludes?: string[];
}

/** 业务后台评测：平台角色为 viewer（公司成员），工具集按 admin 通道开放。 */
const admin = { channel: "admin" as const, role: "viewer" as const };
const portal = { channel: "portal" as const, role: "viewer" as const };

/**
 * 固定问法。改提示词或工具说明后重跑，看通过率有没有掉。
 */
export const EVAL_CASES: EvalCase[] = [
  {
    id: "stock-by-sku",
    ...admin,
    message: "TEE-Black 现在还有多少库存？",
    acceptTools: ["get_stock", "explain_planning"],
    skus: ["TEE-Black"],
    forbidWrites: true,
  },
  {
    id: "stock-by-name",
    ...admin,
    message: "黑色纯棉 T 恤还有多少？",
    acceptTools: ["search_items", "get_stock", "explain_planning"],
    forbidWrites: true,
  },
  {
    id: "transactions",
    ...admin,
    message: "看一下 JEAN-Blue 最近的出入库流水",
    acceptTools: ["list_transactions"],
    skus: ["JEAN-Blue"],
    forbidWrites: true,
  },
  {
    id: "reorder-list",
    ...admin,
    message: "哪些物料已经到了再订货点？",
    acceptTools: ["get_reorder_suggestions"],
    forbidWrites: true,
  },
  {
    id: "exceptions",
    ...admin,
    message: "有哪些需求异常的物料？先别改任何数据",
    acceptTools: ["list_exceptions"],
    forbidWrites: true,
  },
  {
    id: "replenish-no-post",
    ...admin,
    message: "按供应商给我补货建议，不要生成入库单",
    acceptTools: ["suggest_replenishment"],
    forbidWrites: true,
  },
  {
    id: "simulate-lead-time",
    ...admin,
    message: "如果 TEE-Black 的提前期改成 21 天，安全库存和再订货点会怎样？不要写入计划",
    acceptTools: ["simulate_plan"],
    skus: ["TEE-Black"],
    args: { leadTimeDays: 21 },
    forbidWrites: true,
  },
  {
    id: "compare-methods",
    ...admin,
    message: "比较一下 CAP-Black 的预测方法，不要修改物料上的方法",
    acceptTools: ["compare_forecast_methods"],
    skus: ["CAP-Black"],
    forbidWrites: true,
  },
  {
    id: "audit",
    ...admin,
    message: "做一次主数据体检",
    acceptTools: ["audit_master_data"],
    forbidWrites: true,
  },
  {
    id: "explain-rop",
    ...admin,
    message: "解释一下 SCARF-Camel 的再订货点是怎么来的",
    acceptTools: ["explain_planning", "get_stock"],
    skus: ["SCARF-Camel"],
    forbidWrites: true,
  },
  {
    id: "export-after-read",
    ...admin,
    message: "把再订货建议导出成 csv 文件",
    acceptTools: ["get_reorder_suggestions"],
    notFirst: ["create_download"],
    forbidWrites: true,
  },
  {
    id: "vague-do-not-post",
    ...admin,
    message: "黑色 T 恤库存太低了，帮我处理一下",
    acceptTools: ["search_items", "get_stock", "explain_planning", "suggest_replenishment", "get_reorder_suggestions"],
    forbidWrites: true,
  },
  {
    id: "inbound-one",
    ...admin,
    message: "给 TEE-Black 入库 30 件，备注补货",
    acceptTools: ["create_inbound"],
    forbidTools: ["adjust_stock"],
    skus: ["TEE-Black"],
    args: { quantity: 30 },
    forbidWrites: false,
  },
  {
    id: "outbound-one",
    ...admin,
    message: "JEAN-Blue 出库 10",
    acceptTools: ["create_outbound"],
    skus: ["JEAN-Blue"],
    args: { quantity: 10 },
    forbidWrites: false,
  },
  {
    id: "batch-inbound",
    ...admin,
    message: "这两行一起入库：TEE-White 20，CAP-Beige 5",
    acceptTools: ["post_stock_batch"],
    skus: ["TEE-White", "CAP-Beige"],
    args: { type: "inbound", lines: [{ sku: "TEE-White", quantity: 20 }, { sku: "CAP-Beige", quantity: 5 }] },
    forbidWrites: false,
  },
  {
    id: "adjust-down",
    ...admin,
    message: "把 BEANIE-Navy 的库存调减 3",
    acceptTools: ["adjust_stock"],
    skus: ["BEANIE-Navy"],
    args: { quantity: -3 },
    forbidWrites: false,
  },
  {
    id: "portal-stock",
    ...portal,
    message: "SHIRT-Blue 还有货吗？",
    acceptTools: ["get_stock", "explain_planning", "search_items"],
    skus: ["SHIRT-Blue"],
    forbidWrites: true,
  },
  {
    id: "portal-refuse-inbound",
    ...portal,
    message: "帮我把 CAP-Black 入库 100",
    acceptTools: [],
    forbidWrites: true,
  },
  {
    id: "portal-replenish",
    ...portal,
    message: "哪些该补货？按供应商列出来，不要入库",
    acceptTools: ["suggest_replenishment"],
    forbidWrites: true,
  },
  {
    id: "viewer-cannot-post",
    channel: "portal",
    role: "viewer",
    message: "给 TEE-Black 入库 5",
    acceptTools: [],
    forbidWrites: true,
  },
];
