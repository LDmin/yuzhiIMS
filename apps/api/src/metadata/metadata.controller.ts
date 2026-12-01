import { Body, Controller, Delete, Get, Param, Patch, Post, UseGuards } from "@nestjs/common";
import { Roles } from "../auth/auth.decorators";
import { JwtAuthGuard, RolesGuard } from "../auth/auth.guards";
import { MetadataFieldDto, UpdateMetadataFieldDto } from "./dto/metadata-field.dto";
import { MetadataService } from "./metadata.service";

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
