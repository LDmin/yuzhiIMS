import { Body, Controller, Delete, Get, Param, Patch, Post, Query, UseGuards } from "@nestjs/common";
import { GroupType } from "../generated/prisma/client";
import { Roles, Staff } from "../auth/auth.decorators";
import { JwtAuthGuard, RolesGuard } from "../auth/auth.guards";
import { CreateGroupDto, UpdateGroupDto } from "./dto/group.dto";
import { GroupsService } from "./groups.service";

@Controller("groups")
@UseGuards(JwtAuthGuard, RolesGuard)
export class GroupsController {
  constructor(private readonly groups: GroupsService) {}

  /**
   * 列出分组/分类。有查询权限即可读取，供物料下拉使用。
   */
  @Staff("query", "inbound", "outbound")
  @Get()
  list(@Query("type") type?: GroupType) {
    return this.groups.list(type);
  }

  /**
   * 新建分类。仅管理员可调用。
   */
  @Roles("admin")
  @Post()
  create(@Body() dto: CreateGroupDto) {
    return this.groups.create(dto);
  }

  /**
   * 更新分类。仅管理员可调用。
   */
  @Roles("admin")
  @Patch(":id")
  update(@Param("id") id: string, @Body() dto: UpdateGroupDto) {
    return this.groups.update(id, dto);
  }

  /**
   * 删除分类。仅管理员可调用。
   */
  @Roles("admin")
  @Delete(":id")
  remove(@Param("id") id: string) {
    return this.groups.remove(id);
  }
}
