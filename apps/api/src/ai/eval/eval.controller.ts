import { Body, Controller, Get, Post, Res, UseGuards } from "@nestjs/common";
import type { Response } from "express";
import { Roles } from "../../auth/auth.decorators";
import { JwtAuthGuard, RolesGuard } from "../../auth/auth.guards";
import { EVAL_CASES } from "./cases";
import type { EvalCase } from "./cases";
import { EvalService } from "./eval.service";
import { casesToWorkbook } from "./sheet";

@Controller("ai/eval")
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles("super_admin")
export class EvalController {
  /**
   * 注入评测服务。
   * @param evals 评测服务
   */
  constructor(private readonly evals: EvalService) {}

  /**
   * 下载当前内置用例，作为可修改的示例文件。
   * @param res 文件响应
   */
  @Get("sample")
  sample(@Res() res: Response) {
    this.sendWorkbook(res, EVAL_CASES, "eval-sample.xlsx");
  }

  /**
   * 解析评测文件并返回用例，不调用模型。
   * @param body 评测文件 JSON
   * @returns 校验后的用例
   */
  @Post("preview")
  preview(@Body() body: unknown) {
    return this.evals.preview(body);
  }

  /**
   * 执行页面确认后的用例，返回每条结果和优化建议。
   * 客户端在结果返回前断开时，停止后续模型请求。
   * @param body 用例 JSON
   * @param res 用来判断连接是否还在
   * @returns 评测报告
   */
  @Post()
  run(@Body() body: unknown, @Res({ passthrough: true }) res: Response) {
    const abort = new AbortController();
    const onClose = () => {
      if (!res.writableEnded) abort.abort();
    };
    res.on("close", onClose);
    return this.evals.run(body, abort.signal).finally(() => res.off("close", onClose));
  }

  /**
   * 把用例写成 Excel 并作为附件返回。
   * @param res 文件响应
   * @param cases 要写入的用例
   * @param filename 下载文件名
   */
  private sendWorkbook(res: Response, cases: EvalCase[], filename: string) {
    res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
    res.setHeader("Content-Disposition", `attachment; filename="${filename}"`);
    res.send(casesToWorkbook(cases));
  }
}
