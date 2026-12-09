import { Body, Controller, ForbiddenException, Get, Post, Query, UseGuards } from "@nestjs/common";
import { tenantScope } from "../company/tenant";
import { AuthUser, CurrentUser, Staff } from "../auth/auth.decorators";
import { JwtAuthGuard, RolesGuard } from "../auth/auth.guards";
import { CreateDocumentDto } from "./dto/create-document.dto";
import { InventoryService } from "./inventory.service";

@Controller("inventory")
@UseGuards(JwtAuthGuard, RolesGuard)
export class InventoryController {
  /**
   * 注入库存服务。
   * @param inventory 库存服务
   */
  constructor(private readonly inventory: InventoryService) {}

  /**
   * 返回库存总览和补货建议。
   */
  @Staff("query")
  @Get("overview")
  overview(@CurrentUser() user: AuthUser) {
    return this.inventory.overview(tenantScope(user));
  }

  /**
   * 按当前用户权限返回总览图表和实时动态。
   * @param user 当前登录用户
   * @returns 库存、出入库、人员和 AI 统计
   */
  @Staff("query", "inbound", "outbound")
  @Get("dashboard")
  dashboard(@CurrentUser() user: AuthUser) {
    return this.inventory.dashboard(user, tenantScope(user));
  }

  /**
   * 返回最近的库存单据。
   */
  @Staff("query", "inbound", "outbound")
  @Get("documents")
  documents(@CurrentUser() user: AuthUser) {
    return this.inventory.documents(tenantScope(user));
  }

  /**
   * 返回库存流水。
   * @param sku 物料编码，可空
   * @returns 流水列表
   */
  @Staff("query")
  @Get("transactions")
  transactions(@CurrentUser() user: AuthUser, @Query("sku") sku?: string) {
    return this.inventory.transactions(sku, tenantScope(user));
  }

  /**
   * 返回现存加在途已降到再订货点及以下的物料。
   */
  @Staff("query")
  @Get("suggestions")
  async suggestions(@CurrentUser() user: AuthUser) {
    const overview = await this.inventory.overview(tenantScope(user));
    return overview.suggestions;
  }

  /**
   * 手工办理入库、出库或调整。仅管理员可调用。
   * @param dto 单据类型、备注和明细
   * @param user 当前操作人
   * @returns 已过账的单据
   */
  @Post("documents")
  create(@Body() dto: CreateDocumentDto, @CurrentUser() user: AuthUser) {
    const allowed =
      (dto.type === "inbound" && user.canInbound) ||
      (dto.type === "outbound" && user.canOutbound) ||
      (dto.type === "adjust" && user.canAdjust);
    if (!allowed) throw new ForbiddenException("没有权限执行此操作");
    return this.inventory.createDocument({
      type: dto.type,
      source: "manual",
      warehouseCode: dto.warehouseCode,
      note: dto.note,
      lines: dto.lines,
      userId: user.id,
      scope: tenantScope(user),
    });
  }
}
