import { Body, Controller, Get, Param, Patch, Post, UseGuards } from "@nestjs/common";
import { Roles } from "../auth/auth.decorators";
import { JwtAuthGuard, RolesGuard } from "../auth/auth.guards";
import { CreateStaffDto } from "./dto/create-staff.dto";
import { UpdateStaffDto } from "./dto/update-staff.dto";
import { UsersService } from "./users.service";

@Controller("users")
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles("super_admin")
export class UsersController {
  constructor(private readonly users: UsersService) {}

  /**
   * 列出平台超级管理员。
   */
  @Get()
  list() {
    return this.users.list();
  }

  /**
   * 新建超级管理员（手机号）。
   */
  @Post()
  create(@Body() dto: CreateStaffDto) {
    return this.users.create(dto);
  }

  /**
   * 修改超级管理员启停或姓名。
   */
  @Patch(":id")
  update(@Param("id") id: string, @Body() dto: UpdateStaffDto) {
    return this.users.update(id, dto);
  }
}
