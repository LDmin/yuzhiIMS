import { Body, Controller, Delete, Get, Param, Patch, Post, Query, UseGuards } from "@nestjs/common";
import { AbcClass, ForecastMethod } from "../generated/prisma/client";
import { FORECAST_METHODS } from "@yuzhi/shared";
import { Type } from "class-transformer";
import { IsIn, IsNumber, IsObject, IsOptional, IsString, MaxLength, Min, MinLength } from "class-validator";
import { Roles, Staff } from "../auth/auth.decorators";
import { JwtAuthGuard, RolesGuard } from "../auth/auth.guards";
import { ItemsService } from "./items.service";

class CreateItemDto {
  @IsString()
  @MinLength(1)
  sku: string;

  @IsString()
  @MinLength(1)
  name: string;

  @IsIn(["A", "B", "C"])
  abcClass: AbcClass;

  @Type(() => Number)
  @IsNumber()
  @Min(0)
  unitCost: number;

  @IsOptional()
  @IsString()
  uom?: string;
}

class UpdatePolicyDto {
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0.5)
  serviceLevel?: number;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(1)
  orderCycleDays?: number;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(1)
  leadTimeDays?: number;

  @IsOptional()
  @IsIn(["week", "month"])
  forecastInterval?: "week" | "month";

  @IsOptional()
  @IsIn([...FORECAST_METHODS])
  forecastMethod?: ForecastMethod;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0.01)
  alpha?: number;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0.01)
  beta?: number;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(1)
  movingWindow?: number;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  orderCost?: number;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  carryingCostRate?: number;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  annualDemandOverride?: number | null;
}

class UpdateItemMetadataDto {
  @IsObject()
  values: Record<string, unknown>;
}

class AddItemImageDto {
  @IsString()
  @MinLength(1)
  @MaxLength(4_000_000)
  dataUrl: string;
}

@Controller("items")
@UseGuards(JwtAuthGuard, RolesGuard)
export class ItemsController {
  /**
   * 注入物料服务。
   * @param items 物料服务
   */
  constructor(private readonly items: ItemsService) {}

  /**
   * 搜索物料。
   * @param q SKU 或名称关键字
   * @returns 物料卡片列表
   */
  @Staff("query", "inbound", "outbound")
  @Get()
  list(@Query("q") q?: string) {
    return this.items.list(q);
  }

  /**
   * 读取一条物料的详情。
   * @param id 物料主键
   * @returns 物料详情
   */
  @Staff("query", "inbound", "outbound")
  @Get(":id")
  get(@Param("id") id: string) {
    return this.items.get(id);
  }

  /**
   * 新建物料。仅管理员可调用。
   * @param dto 物料基本资料
   * @returns 新建后的物料卡片
   */
  @Roles("admin")
  @Post()
  create(@Body() dto: CreateItemDto) {
    return this.items.create(dto);
  }

  /**
   * 更新计划策略。仅管理员可调用。
   * @param id 物料主键
   * @param dto 要修改的策略字段
   * @returns 更新后的物料详情
   */
  @Roles("admin")
  @Patch(":id/policy")
  updatePolicy(@Param("id") id: string, @Body() dto: UpdatePolicyDto) {
    return this.items.updatePolicy(id, dto);
  }

  /**
   * 保存物料的自定义元数据。仅管理员可调用。
   * @param id 物料主键
   * @param dto 以字段编码为键的值
   * @returns 更新后的物料详情
   */
  @Roles("admin")
  @Patch(":id/metadata")
  updateMetadata(@Param("id") id: string, @Body() dto: UpdateItemMetadataDto) {
    return this.items.updateMetadata(id, dto.values);
  }

  /**
   * 给物料追加一张图片。仅管理员可调用。
   * @param id 物料主键
   * @param dto 图片 data URL
   * @returns 更新后的物料详情
   */
  @Roles("admin")
  @Post(":id/images")
  addImage(@Param("id") id: string, @Body() dto: AddItemImageDto) {
    return this.items.addImage(id, dto.dataUrl);
  }

  /**
   * 删除物料的一张图片。仅管理员可调用。
   * @param id 物料主键
   * @param imageId 图片主键
   * @returns 更新后的物料详情
   */
  @Roles("admin")
  @Delete(":id/images/:imageId")
  removeImage(@Param("id") id: string, @Param("imageId") imageId: string) {
    return this.items.removeImage(id, imageId);
  }
}
