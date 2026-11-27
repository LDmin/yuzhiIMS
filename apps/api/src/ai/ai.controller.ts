import { createReadStream, existsSync } from "fs";
import { join } from "path";
import { Body, Controller, ForbiddenException, Get, HttpException, NotFoundException, Param, Post, Query, Req, Res, StreamableFile, UseGuards } from "@nestjs/common";
import { AiChannel, isAdminRole } from "@yuzhi/shared";
import { Type } from "class-transformer";
import { ArrayMaxSize, IsArray, IsIn, IsOptional, IsString, MaxLength, ValidateNested } from "class-validator";
import type { Request, Response } from "express";
import { AuthUser, CurrentUser } from "../auth/auth.decorators";
import { JwtAuthGuard, RolesGuard } from "../auth/auth.guards";
import { generatedDir } from "./downloads";
import { AiService, ChatEvent } from "./ai.service";

class AttachmentDto {
  @IsString()
  @MaxLength(80)
  name: string;

  @IsString()
  @MaxLength(120)
  mime: string;

  @IsString()
  @MaxLength(3_200_000)
  dataUrl: string;
}

class ChatDto {
  @IsOptional()
  @IsString()
  conversationId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(8_000)
  message?: string;

  @IsIn(["admin", "portal"])
  channel: AiChannel;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(4)
  @ValidateNested({ each: true })
  @Type(() => AttachmentDto)
  attachments?: AttachmentDto[];
}

@Controller("ai")
@UseGuards(JwtAuthGuard, RolesGuard)
export class AiController {
  /**
   * 注入 AI 服务。
   * @param ai AI 服务
   */
  constructor(private readonly ai: AiService) {}

  /**
   * 列出当前用户的对话。
   * @param user 当前用户
   * @param channel 后台或前台，缺省为后台
   * @returns 对话列表
   */
  /**
   * 下载出入库模板。Excel 可以直接打开。
   * @returns CSV 文件
   */
  @Get("templates/stock.csv")
  stockTemplate() {
    const csv = "\uFEFFSKU,数量,备注\nTEE-Black,30,补货\nJEAN-Blue,10,门店补货\n";
    return new StreamableFile(Buffer.from(csv), {
      type: "text/csv; charset=utf-8",
      disposition: "attachment; filename=\"stock-template.csv\"",
    });
  }

  /**
   * 下载当前用户生成的报告、表格或演示文稿。
   * @param user 当前用户
   * @param id 文件主键
   * @returns 文件流
   */
  @Get("files/:id")
  async download(@CurrentUser() user: AuthUser, @Param("id") id: string) {
    const file = await this.ai.findFile(user.id, id);
    const path = join(generatedDir, file.storedName);
    if (!existsSync(path)) throw new NotFoundException("文件不存在");
    return new StreamableFile(createReadStream(path), {
      type: file.mime,
      disposition: `attachment; filename*=UTF-8''${encodeURIComponent(file.filename)}`,
    });
  }

  @Get("conversations")
  conversations(@CurrentUser() user: AuthUser, @Query("channel") channel: AiChannel = "admin") {
    assertAiAccess(user, channel === "portal" ? "portal" : "admin");
    return this.ai.conversations(user.id, channel === "portal" ? "portal" : "admin");
  }

  /**
   * 发送一条对话消息，并用 SSE 把模型输出持续写回。
   * @param user 当前用户
   * @param dto 会话、消息和入口
   * @param req 用来感知客户端断开
   * @param res SSE 响应
   */
  @Post("chat")
  async chat(@CurrentUser() user: AuthUser, @Body() dto: ChatDto, @Req() req: Request, @Res() res: Response) {
    assertAiAccess(user, dto.channel);
    res.status(200);
    res.setHeader("Content-Type", "text/event-stream; charset=utf-8");
    res.setHeader("Cache-Control", "no-cache, no-transform");
    res.setHeader("Connection", "keep-alive");
    res.setHeader("X-Accel-Buffering", "no");
    res.flushHeaders();

    const abort = new AbortController();
    const onClose = () => {
      if (!res.writableEnded) abort.abort();
    };
    req.on("close", onClose);
    const write = (event: ChatEvent) => {
      if (!res.writableEnded) res.write(`data: ${JSON.stringify(event)}\n\n`);
    };

    try {
      for await (const event of this.ai.chatStream(user, dto, abort.signal)) write(event);
    } catch (error) {
      write({ type: "error", message: errorText(error) });
    } finally {
      req.off("close", onClose);
      if (!res.writableEnded) res.end();
    }
  }
}

/**
 * 前台对话需要查询权限，后台对话只允许管理员。
 * @param user 当前用户
 * @param channel 后台或前台
 */
function assertAiAccess(user: AuthUser, channel: AiChannel) {
  if (channel === "admin" && !isAdminRole(user.role)) throw new ForbiddenException("没有权限执行此操作");
  if (!isAdminRole(user.role) && !user.canQuery) throw new ForbiddenException("没有权限执行此操作");
}

/**
 * 把接口异常收成一句给前端看的话。
 * @param error 捕获到的异常
 * @returns 错误说明
 */
function errorText(error: unknown) {
  if (error instanceof HttpException) {
    const body = error.getResponse();
    if (typeof body === "string") return body;
    if (body && typeof body === "object" && "message" in body) {
      const message = (body as { message?: string | string[] }).message;
      return Array.isArray(message) ? message.join("；") : message || error.message;
    }
  }
  return error instanceof Error ? error.message : "AI 调用失败";
}
