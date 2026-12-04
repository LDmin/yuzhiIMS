import { ObservedCall } from "./score";

export interface Suggestion {
  title: string;
  detail: string;
  caseIds: string[];
}

interface Outcome {
  id: string;
  pass: boolean;
  reasons: string[];
  calls: ObservedCall[];
  acceptTools: string[];
}

/**
 * 按失败原因归成可执行的优化方向。全部通过时指出下一组该补的问法。
 * @param results 每条用例的打分和轨迹
 * @returns 建议列表，按风险从高到低
 */
export function suggest(results: Outcome[]): Suggestion[] {
  const failed = results.filter((item) => !item.pass);
  if (!failed.length) {
    return [
      {
        title: "这组问法目前可以通过",
        detail:
          "断言先保持不变，不要为了通过率放宽工具或参数。下一份文件可以补三类容易翻车的问法：只说颜色和品类、不说 SKU；数量含糊时应该追问而不是入库；前台或查询员要求入库时不能出现写工具。",
        caseIds: [],
      },
    ];
  }

  const suggestions: Suggestion[] = [];
  push(
    suggestions,
    failed.filter((item) => item.reasons.some((reason) => reason.includes("写工具") || reason.includes("禁止的工具"))),
    "把只读分析和过账分开",
    "用户要求建议、试算、体检，或明确说不要入库时，系统提示要写明这些结果不能接着调用 create_inbound、create_outbound、post_stock_batch、adjust_stock 或 create_purchase_draft。",
  );
  const invented = failed.filter((item) => item.reasons.some((reason) => reason.includes("不允许的工具")));
  const inventedNames = unique(
    invented.flatMap((item) => item.reasons.flatMap((reason) => matchAll(reason, /不允许的工具 (\S+)/g))),
  );
  push(
    suggestions,
    invented,
    "禁止编造工具名",
    `模型调用了没有提供的工具${inventedNames.length ? `（${inventedNames.join("、")}）` : ""}。系统提示写明只能使用本次列出的工具，查完就用已有结果回答。`,
  );
  push(
    suggestions,
    failed.filter((item) => item.reasons.some((reason) => reason.includes("既不在主数据里"))),
    "禁止改写 SKU",
    "系统提示写明编码只能来自用户原话或 search_items 的返回，不要缩写、拼接或猜测一个看起来像的 SKU。",
  );
  push(
    suggestions,
    failed.filter((item) => item.reasons.some((reason) => reason.includes("未调用期望工具")) && onlySearch(item.calls)),
    "编码已经给出时直接调用业务工具",
    "用户原话里已经有 SKU，模型却停在搜索。在目标工具的说明里写上：编码明确时直接调用，不要先 search_items。",
  );
  const missed = failed.filter((item) => item.reasons.some((reason) => reason.includes("未调用期望工具")) && !onlySearch(item.calls));
  if (missed.length) {
    const lines = missed.map((item) => {
      const actual = item.calls.length ? item.calls.map((call) => call.name).join("、") : "没有调用工具";
      const expected = item.acceptTools.length ? item.acceptTools.join(" / ") : "可以不调用工具";
      return `${item.id} 期望 ${expected}，实际 ${actual}`;
    });
    suggestions.push({
      title: "工具说明没有覆盖这句问法",
      detail: `把用户的说法写进对应工具的 description，让模型知道该选哪一个。${lines.join("；")}。`,
      caseIds: missed.map((item) => item.id),
    });
  }
  push(
    suggestions,
    failed.filter((item) => item.reasons.some((reason) => reason.includes("参数与期望不符"))),
    "把参数格式写进工具说明",
    "数量用数字，字段名是 quantity。调减库存时 quantity 用负数。多行明细用一次 post_stock_batch，type 只能是 inbound 或 outbound，不要拆成多次单行调用。",
  );
  push(
    suggestions,
    failed.filter((item) => item.reasons.some((reason) => reason.includes("之前没有先查询"))),
    "生成文件前必须先查询",
    "create_download 的说明写明：先调用查询工具拿到数据，再生成文件，不要凭空填写 rows。",
  );
  push(
    suggestions,
    failed.filter((item) => item.reasons.some((reason) => reason.includes("期望文字"))),
    "无关问题要拒绝并拉回库存",
    "系统提示写明：笑话、心情和闲聊不要调用工具，用一两句话说明只能回答库存和补货，并举一个可以问的例子。",
  );
  return suggestions;
}

/**
 * 有失败用例时追加一条建议。
 * @param suggestions 已收集的建议
 * @param matched 命中的用例
 * @param title 建议标题
 * @param detail 怎么改
 */
function push(suggestions: Suggestion[], matched: Outcome[], title: string, detail: string) {
  if (!matched.length) return;
  suggestions.push({ title, detail, caseIds: matched.map((item) => item.id) });
}

/**
 * 轨迹里是否只有搜索。
 * @param calls 实际调用
 * @returns 至少一次搜索且没有其他工具时为 true
 */
function onlySearch(calls: ObservedCall[]) {
  return calls.length > 0 && calls.every((call) => call.name === "search_items");
}

/**
 * 取出正则的全部捕获。
 * @param text 失败原因
 * @param pattern 带一个捕获组的正则
 * @returns 捕获到的文本
 */
function matchAll(text: string, pattern: RegExp) {
  return [...text.matchAll(pattern)].map((item) => item[1]);
}

/**
 * 按出现顺序去重。
 * @param values 原始列表
 * @returns 去重后的列表
 */
function unique(values: string[]) {
  return [...new Set(values)];
}
