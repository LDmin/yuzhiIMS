import { Controller, Param, Post, UseGuards } from "@nestjs/common";
import { Roles } from "../auth/auth.decorators";
import { JwtAuthGuard, RolesGuard } from "../auth/auth.guards";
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
  @Roles("admin")
  @Post("run-all")
  runAll() {
    return this.planning.runAll();
  }

  /**
   * 重算一条物料的计划。仅管理员可调用。
   * @param itemId 物料主键
   * @returns 重算后的物料详情
   */
  @Roles("admin")
  @Post("run/:itemId")
  run(@Param("itemId") itemId: string) {
    return this.planning.run(itemId);
  }
}
