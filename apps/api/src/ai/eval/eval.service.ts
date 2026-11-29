import { BadRequestException, ConflictException, Injectable } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { PrismaService } from "../../prisma/prisma.module";
import { EvalCase } from "./cases";
import { runEval } from "./execute";
import { parseEvalFile } from "./parse";
import { normalizeEvalUpload } from "./sheet";

@Injectable()
export class EvalService {
  private running = false;

  /**
   * 注入配置和数据库。评测只读主数据，不另开连接。
   * @param config 环境配置
   * @param prisma 数据库客户端
   */
  constructor(
    private readonly config: ConfigService,
    private readonly prisma: PrismaService,
  ) {}

  /**
   * 只解析评测文件，不调用模型。
   * @param body 评测文件 JSON
   * @returns 校验后的用例
   */
  preview(body: unknown) {
    return { cases: this.readCases(body) };
  }

  /**
   * 校验用例并执行。同一时间只跑一份，写操作不落库。
   * @param body 页面确认后的用例 JSON
   * @param signal 请求断开时中止模型调用
   * @returns 通过情况和优化建议
   */
  async run(body: unknown, signal?: AbortSignal) {
    if (this.running) throw new ConflictException("已有评测在执行，请等它结束后再开始");
    const cases = this.readCases(body);
    const apiKey = this.config.get<string>("AI_API_KEY")?.trim();
    if (!apiKey) throw new BadRequestException("未配置 AI_API_KEY");
    this.running = true;
    try {
      return await runEval({
        prisma: this.prisma,
        apiKey,
        baseURL: this.config.get<string>("AI_BASE_URL")?.trim() || "https://api.deepseek.com/v1",
        model: this.config.get<string>("AI_MODEL")?.trim() || "deepseek-chat",
        cases,
        signal,
      });
    } catch (error) {
      if (signal?.aborted) throw new BadRequestException("评测已中断");
      throw new BadRequestException(error instanceof Error ? error.message : "评测失败");
    } finally {
      this.running = false;
    }
  }

  /**
   * 把上传内容收成用例。格式不对时返回 400。
   * @param body 评测文件或页面提交的用例
   * @returns 校验后的用例
   */
  private readCases(body: unknown): EvalCase[] {
    try {
      return parseEvalFile(normalizeEvalUpload(body));
    } catch (error) {
      const text = error instanceof Error ? error.message : "评测文件无法读取";
      throw new BadRequestException(text.split("\n"));
    }
  }
}
