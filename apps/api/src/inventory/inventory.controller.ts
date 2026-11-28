import { Body, Controller, ForbiddenException, Get, Post, Query, UseGuards } from "@nestjs/common";
import { Type } from "class-transformer";
import { IsArray, IsIn, IsNumber, IsOptional, IsString, MinLength, ValidateNested } from "class-validator";
import { isAdminRole } from "@yuzhi/shared";
import { AuthUser, CurrentUser, Staff } from "../auth/auth.decorators";
import { JwtAuthGuard, RolesGuard } from "../auth/auth.guards";
import { InventoryService } from "./inventory.service";

class LineDto {
  @IsString()
  @MinLength(1)
  sku: string;

  @Type(() => Number)
  @IsNumber()
  qty: number;
}

class CreateDocumentDto {
  @IsIn(["inbound", "outbound", "adjust"])
  type: "inbound" | "outbound" | "adjust";

  @IsOptional()
  @IsString()
  note?: string;

  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => LineDto)
  lines: LineDto[];
}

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
  overview() {
    return this.inventory.overview();
  }

  /**
   * 按当前用户权限返回总览图表和实时动态。
   * @param user 当前登录用户
   * @returns 库存、出入库、人员和 AI 统计
   */
  @Staff("query", "inbound", "outbound")
  @Get("dashboard")
  dashboard(@CurrentUser() user: AuthUser) {
    return this.inventory.dashboard(user);
  }

  /**
   * 返回最近的库存单据。
   */
  @Staff("query", "inbound", "outbound")
  @Get("documents")
  documents() {
    return this.inventory.documents();
  }

  /**
   * 返回库存流水。
   * @param sku 物料编码，可空
   * @returns 流水列表
   */
  @Staff("query")
  @Get("transactions")
  transactions(@Query("sku") sku?: string) {
    return this.inventory.transactions(sku);
  }

  /**
   * 返回现存加在途已降到再订货点及以下的物料。
   */
  @Staff("query")
  @Get("suggestions")
  async suggestions() {
    const overview = await this.inventory.overview();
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
    if (!isAdminRole(user.role)) {
      const allowed = (dto.type === "inbound" && user.canInbound) || (dto.type === "outbound" && user.canOutbound);
      if (!allowed) throw new ForbiddenException("没有权限执行此操作");
    }
    return this.inventory.createDocument({
      type: dto.type,
      source: "manual",
      note: dto.note,
      lines: dto.lines,
      userId: user.id,
    });
  }
}
