import { loadRootEnv } from "../../common/load-env";
import { createPrismaClient } from "../../prisma/create-client";
import { EVAL_CASES } from "./cases";
import { runEval } from "./execute";

/**
 * 命令行入口。和后台评测页使用同一套执行与建议。
 */
async function main() {
  loadRootEnv();
  const apiKey = process.env.AI_API_KEY?.trim();
  if (!apiKey) throw new Error("未配置 AI_API_KEY");
  const model = process.env.AI_MODEL?.trim() || "deepseek-chat";
  const only = readIdFilter(process.argv.slice(2));
  const cases = only ? EVAL_CASES.filter((item) => item.id === only) : EVAL_CASES;
  if (!cases.length) throw new Error(`没有用例 ${only}`);

  const prisma = createPrismaClient();
  try {
    const report = await runEval({
      prisma,
      apiKey,
      baseURL: process.env.AI_BASE_URL?.trim() || "https://api.deepseek.com/v1",
      model,
      cases,
    });
    for (const result of report.results) {
      const detail = result.calls.length ? result.calls.map((call) => `${call.name} ${JSON.stringify(call.arguments)}`).join(" | ") : "无工具调用";
      console.log(`${result.pass ? "通过" : "失败"}  ${result.id}`);
      console.log(`  ${detail}`);
      if (result.reply) console.log(`  回复：${result.reply}`);
      for (const reason of result.reasons) console.log(`  ${reason}`);
    }
    console.log(`\n${report.passed}/${report.total} 通过，模型 ${report.model}`);
    for (const item of report.suggestions) {
      console.log(`\n${item.title}`);
      console.log(item.detail);
      if (item.caseIds.length) console.log(`涉及：${item.caseIds.join("、")}`);
    }
    if (report.passed !== report.total) process.exitCode = 1;
  } finally {
    await prisma.$disconnect();
  }
}

/**
 * 读取 `--id 用例`，只跑这一条。
 * @param argv 命令行参数
 * @returns 用例编号；未指定时为空
 */
function readIdFilter(argv: string[]): string | undefined {
  const index = argv.indexOf("--id");
  return index >= 0 ? argv[index + 1] : undefined;
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
