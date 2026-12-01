import { Body, Controller, Get, Param, Patch, Post, UseGuards } from "@nestjs/common";
import { Roles } from "../auth/auth.decorators";
import { JwtAuthGuard, RolesGuard } from "../auth/auth.guards";
import { CreateStaffDto } from "./dto/create-staff.dto";
import { UpdateStaffDto } from "./dto/update-staff.dto";
import { UsersService } from "./users.service";

@Controller("users")
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles("admin")
export class UsersController {
  /**
   * 注入人员服务。
   * @param users 人员服务
   */
  constructor(private readonly users: UsersService) {}

  /**
   * 列出查询员。仅管理员可调用。
   * @returns 查询员列表
   */
  @Get()
  list() {
    return this.users.list();
  }

  /**
   * 添加查询员。仅管理员可调用。
   * @param dto 账号、密码、姓名和权限开关
   * @returns 新建的查询员
   */
  @Post()
  create(@Body() dto: CreateStaffDto) {
    return this.users.create(dto);
  }

  /**
   * 修改查询员的启用状态和权限开关。仅管理员可调用。
   * @param id 用户主键
   * @param dto 要改的开关
   * @returns 更新后的查询员
   */
  @Patch(":id")
  update(@Param("id") id: string, @Body() dto: UpdateStaffDto) {
    return this.users.update(id, dto);
  }
}
