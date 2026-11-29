import { BadRequestException, Injectable, NotFoundException, OnModuleInit } from "@nestjs/common";
import { PrismaService } from "../prisma/prisma.module";
import { DEFAULT_AI_PROMPTS, ensureAiPrompts } from "./prompts";

@Injectable()
export class PromptService implements OnModuleInit {
  /**
   * 注入数据库。
   * @param prisma 数据库客户端
   */
  constructor(private readonly prisma: PrismaService) {}

  /**
   * 启动时补上还没有的默认提示词。
   */
  async onModuleInit() {
    await ensureAiPrompts(this.prisma);
  }

  /**
   * 列出全部系统提示，按默认顺序排列。
   * @returns 编号、名称和正文
   */
  async list() {
    await ensureAiPrompts(this.prisma);
    const rows = await this.prisma.aiPrompt.findMany({ orderBy: { code: "asc" } });
    const order = new Map<string, number>(DEFAULT_AI_PROMPTS.map((item, index) => [item.code, index]));
    return rows
      .map((row) => ({
        code: row.code,
        name: row.name,
        content: row.content,
        updatedAt: row.updatedAt.toISOString(),
      }))
      .sort((left, right) => (order.get(left.code) ?? 9) - (order.get(right.code) ?? 9));
  }

  /**
   * 修改一段已有提示词的名称或正文。
   * @param code 提示词编号
   * @param input 新的名称和正文
   * @returns 保存后的提示词
   */
  async update(code: string, input: { name: string; content: string }) {
    const name = input.name.trim();
    const content = input.content.trim();
    if (!name) throw new BadRequestException("请填写名称");
    if (!content) throw new BadRequestException("请填写提示词");
    const current = await this.prisma.aiPrompt.findUnique({ where: { code } });
    if (!current) throw new NotFoundException("提示词不存在");
    const row = await this.prisma.aiPrompt.update({
      where: { code },
      data: { name, content },
    });
    return {
      code: row.code,
      name: row.name,
      content: row.content,
      updatedAt: row.updatedAt.toISOString(),
    };
  }
}
