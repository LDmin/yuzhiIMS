import { Body, Controller, Delete, Get, Param, Patch, Post, UseGuards } from "@nestjs/common";
import { MetadataFieldType, MetadataTarget } from "../generated/prisma/client";
import { Type } from "class-transformer";
import { IsArray, IsBoolean, IsIn, IsInt, IsOptional, IsString, MaxLength, MinLength } from "class-validator";
import { Roles } from "../auth/auth.decorators";
import { JwtAuthGuard, RolesGuard } from "../auth/auth.guards";
import { MetadataService } from "./metadata.service";

const TARGETS = ["item", "warehouse", "supplier"] as const;
const FIELD_TYPES = ["text", "number", "date", "boolean", "select"] as const;

class MetadataFieldDto {
  @IsIn(TARGETS)
  target: MetadataTarget;

  @IsString()
  @MinLength(1)
  @MaxLength(64)
  code: string;

  @IsString()
  @MinLength(1)
  @MaxLength(64)
  label: string;

  @IsIn(FIELD_TYPES)
  fieldType: MetadataFieldType;

  @IsOptional()
  @IsBoolean()
  required?: boolean;

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  options?: string[];

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  sortOrder?: number;

  @IsOptional()
  @IsBoolean()
  enabled?: boolean;

  @IsOptional()
  @IsString()
  @MaxLength(255)
  description?: string;
}

class UpdateMetadataFieldDto {
  @IsOptional()
  @IsIn(TARGETS)
  target?: MetadataTarget;

  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(64)
  code?: string;

  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(64)
  label?: string;

  @IsOptional()
  @IsIn(FIELD_TYPES)
  fieldType?: MetadataFieldType;

  @IsOptional()
  @IsBoolean()
  required?: boolean;

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  options?: string[];

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  sortOrder?: number;

  @IsOptional()
  @IsBoolean()
  enabled?: boolean;

  @IsOptional()
  @IsString()
  @MaxLength(255)
  description?: string;
}

@Controller("metadata/fields")
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles("super_admin")
export class MetadataController {
  /**
   * 注入元数据服务。
   * @param metadata 元数据服务
   */
  constructor(private readonly metadata: MetadataService) {}

  /**
   * 列出自定义元数据。仅超级管理员可调用。
   * @returns 字段定义列表
   */
  @Get()
  list() {
    return this.metadata.list();
  }

  /**
   * 新建自定义元数据。仅超级管理员可调用。
   * @param dto 字段定义
   * @returns 保存后的字段
   */
  @Post()
  create(@Body() dto: MetadataFieldDto) {
    return this.metadata.create(dto);
  }

  /**
   * 更新自定义元数据。仅超级管理员可调用。
   * @param id 字段主键
   * @param dto 要修改的内容
   * @returns 更新后的字段
   */
  @Patch(":id")
  update(@Param("id") id: string, @Body() dto: UpdateMetadataFieldDto) {
    return this.metadata.update(id, dto);
  }

  /**
   * 删除自定义元数据。仅超级管理员可调用。
   * @param id 字段主键
   * @returns 删除结果
   */
  @Delete(":id")
  remove(@Param("id") id: string) {
    return this.metadata.remove(id);
  }
}
