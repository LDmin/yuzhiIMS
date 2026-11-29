import { Body, Controller, Get, NotFoundException, Param, Patch, UseGuards } from "@nestjs/common";
import { IsString, MaxLength, MinLength } from "class-validator";
import { Roles } from "../auth/auth.decorators";
import { JwtAuthGuard, RolesGuard } from "../auth/auth.guards";
import { DEFAULT_AI_PROMPTS } from "./prompts";
import { PromptService } from "./prompt.service";

const CODES = DEFAULT_AI_PROMPTS.map((item) => item.code);

class UpdatePromptDto {
  @IsString()
  @MinLength(1)
  @MaxLength(40)
  name: string;

  @IsString()
  @MinLength(1)
  @MaxLength(8000)
  content: string;
}

@Controller("ai/prompts")
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles("super_admin")
export class PromptController {
  /**
   * 注入提示词服务。
   * @param prompts 提示词服务
   */
  constructor(private readonly prompts: PromptService) {}

  /**
   * 列出系统提示。仅超级管理员可调用。
   * @returns 提示词列表
   */
  @Get()
  list() {
    return this.prompts.list();
  }

  /**
   * 保存一段系统提示。仅超级管理员可调用。
   * @param code 提示词编号
   * @param dto 名称和正文
   * @returns 保存后的提示词
   */
  @Patch(":code")
  update(@Param("code") code: string, @Body() dto: UpdatePromptDto) {
    if (!CODES.includes(code as (typeof CODES)[number])) throw new NotFoundException("提示词不存在");
    return this.prompts.update(code, dto);
  }
}
