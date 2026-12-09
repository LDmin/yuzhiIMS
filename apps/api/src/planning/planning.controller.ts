import { Controller, Param, Post, UseGuards } from "@nestjs/common";
import { AuthUser, CurrentUser, Staff } from "../auth/auth.decorators";
import { JwtAuthGuard, RolesGuard } from "../auth/auth.guards";
import { tenantScope } from "../company/tenant";
import { PlanningService } from "./planning.service";

@Controller("planning")
@UseGuards(JwtAuthGuard, RolesGuard)
export class PlanningController {
  /**
   * 注入计划服务。
   * @param planning 计划服务
   */
  constructor(private readonly planning: PlanningService) {}

  /**
   * 重算全部物料的计划。仅管理员可调用。
   */
  @Staff("org")
  @Post("run-all")
  runAll(@CurrentUser() user: AuthUser) {
    return this.planning.runAll(tenantScope(user));
  }

  /**
   * 重算一条物料的计划。仅管理员可调用。
   * @param itemId 物料主键
   * @returns 重算后的物料详情
   */
  @Staff("org")
  @Post("run/:itemId")
  run(@Param("itemId") itemId: string, @CurrentUser() user: AuthUser) {
    return this.planning.run(itemId, tenantScope(user));
  }
}
