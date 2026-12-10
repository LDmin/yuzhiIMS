import { Body, Controller, Delete, Get, Param, Patch, Post, Query, UseGuards } from "@nestjs/common";
import { GroupType } from "../generated/prisma/client";
import { AuthUser, CurrentUser, Staff } from "../auth/auth.decorators";
import { JwtAuthGuard, RolesGuard } from "../auth/auth.guards";
import { tenantScope } from "../company/tenant";
import { CreateGroupDto, UpdateGroupDto } from "./dto/group.dto";
import { GroupsService } from "./groups.service";

@Controller("groups")
@UseGuards(JwtAuthGuard, RolesGuard)
export class GroupsController {
  constructor(private readonly groups: GroupsService) {}

  /**
   * 列出分组/分类。有查询权限即可读取，供物料下拉使用。
   */
  @Staff("query", "inbound", "outbound", "items")
  @Get()
  list(@CurrentUser() user: AuthUser, @Query("type") type?: GroupType) {
    return this.groups.list(type, tenantScope(user));
  }

  /**
   * 新建分类。需要商品管理权限。
   */
  @Staff("items")
  @Post()
  create(@Body() dto: CreateGroupDto, @CurrentUser() user: AuthUser) {
    return this.groups.create(dto, tenantScope(user));
  }

  /**
   * 更新分类。需要商品管理权限。
   */
  @Staff("items")
  @Patch(":id")
  update(@Param("id") id: string, @Body() dto: UpdateGroupDto, @CurrentUser() user: AuthUser) {
    return this.groups.update(id, dto, tenantScope(user));
  }

  /**
   * 删除分类。需要商品管理权限。
   */
  @Staff("items")
  @Delete(":id")
  remove(@Param("id") id: string, @CurrentUser() user: AuthUser) {
    return this.groups.remove(id, tenantScope(user));
  }
}
