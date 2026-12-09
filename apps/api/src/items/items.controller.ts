import { Body, Controller, Delete, Get, Param, Patch, Post, Query, UseGuards } from "@nestjs/common";
import { AuthUser, CurrentUser, Staff } from "../auth/auth.decorators";
import { JwtAuthGuard, RolesGuard } from "../auth/auth.guards";
import { tenantScope } from "../company/tenant";
import { AddItemImageDto } from "./dto/add-item-image.dto";
import { CreateItemDto } from "./dto/create-item.dto";
import { UpdateItemCategoryDto } from "./dto/update-item-category.dto";
import { UpdateItemMetadataDto } from "./dto/update-item-metadata.dto";
import { UpdatePolicyDto } from "./dto/update-policy.dto";
import { ItemsService } from "./items.service";

@Controller("items")
@UseGuards(JwtAuthGuard, RolesGuard)
export class ItemsController {
  /**
   * 注入物料服务。
   * @param items 物料服务
   */
  constructor(private readonly items: ItemsService) {}

  /**
   * 搜索物料。默认按产品聚合；`flat=1` 返回扁平 SKU。未传 page/pageSize 时返回全部命中项。
   * @returns `{ products, items, total, counts }`
   */
  @Staff("query", "inbound", "outbound")
  @Get()
  list(
    @CurrentUser() user: AuthUser,
    @Query("q") q?: string,
    @Query("status") status?: string,
    @Query("category") category?: string,
    @Query("categoryOp") categoryOp?: string,
    @Query("stock") stock?: string,
    @Query("sort") sort?: string,
    @Query("dir") dir?: string,
    @Query("page") page?: string,
    @Query("pageSize") pageSize?: string,
    @Query("flat") flat?: string,
  ) {
    const parsedPage = page != null && page !== "" ? Number(page) : undefined;
    const parsedSize = pageSize != null && pageSize !== "" ? Number(pageSize) : undefined;
    return this.items.search(
      {
        q,
        status: status === "active" || status === "discontinued" ? status : undefined,
        category: category
          ? category
              .split(",")
              .map((part) => part.trim())
              .filter(Boolean)
          : undefined,
        categoryOp: categoryOp === "isNot" ? "isNot" : "is",
        stock: stock === "ok" || stock === "low" || stock === "zero" ? stock : undefined,
        sort,
        dir: dir === "desc" ? "desc" : "asc",
        page: Number.isFinite(parsedPage) ? parsedPage : undefined,
        pageSize: Number.isFinite(parsedSize) ? parsedSize : undefined,
        flat: flat === "1" || flat === "true",
      },
      tenantScope(user),
    );
  }

  /**
   * 读取一条物料的详情。
   * @param id 物料主键
   * @returns 物料详情
   */
  @Staff("query", "inbound", "outbound")
  @Get(":id")
  get(@Param("id") id: string, @CurrentUser() user: AuthUser) {
    return this.items.get(id, tenantScope(user));
  }

  /**
   * 新建物料。仅管理员可调用。
   * @param dto 物料基本资料
   * @returns 新建后的物料卡片
   */
  @Staff("org")
  @Post()
  create(@Body() dto: CreateItemDto, @CurrentUser() user: AuthUser) {
    return this.items.create(dto, tenantScope(user));
  }

  /**
   * 更新计划策略。仅管理员可调用。
   * @param id 物料主键
   * @param dto 要修改的策略字段
   * @returns 更新后的物料详情
   */
  @Staff("org")
  @Patch(":id/policy")
  updatePolicy(@Param("id") id: string, @Body() dto: UpdatePolicyDto, @CurrentUser() user: AuthUser) {
    return this.items.updatePolicy(id, dto, tenantScope(user));
  }

  /**
   * 保存物料的自定义元数据。仅管理员可调用。
   * @param id 物料主键
   * @param dto 以字段编码为键的值
   * @returns 更新后的物料详情
   */
  @Staff("org")
  @Patch(":id/metadata")
  updateMetadata(@Param("id") id: string, @Body() dto: UpdateItemMetadataDto, @CurrentUser() user: AuthUser) {
    return this.items.updateMetadata(id, dto.values, tenantScope(user));
  }

  /**
   * 设置物料商品分类（seasonal 分组）。仅管理员可调用。
   * @param id 物料主键
   * @param dto 分类分组主键，可清空
   * @returns 更新后的物料详情
   */
  @Staff("org")
  @Patch(":id/category")
  updateCategory(@Param("id") id: string, @Body() dto: UpdateItemCategoryDto, @CurrentUser() user: AuthUser) {
    return this.items.updateCategory(id, dto.categoryGroupId ?? null, tenantScope(user));
  }

  /**
   * 给物料追加一张图片。仅管理员可调用。
   * @param id 物料主键
   * @param dto 图片 data URL
   * @returns 更新后的物料详情
   */
  @Staff("org")
  @Post(":id/images")
  addImage(@Param("id") id: string, @Body() dto: AddItemImageDto, @CurrentUser() user: AuthUser) {
    return this.items.addImage(id, dto.dataUrl, tenantScope(user));
  }

  /**
   * 删除物料的一张图片。仅管理员可调用。
   * @param id 物料主键
   * @param imageId 图片主键
   * @returns 更新后的物料详情
   */
  @Staff("org")
  @Delete(":id/images/:imageId")
  removeImage(@Param("id") id: string, @Param("imageId") imageId: string, @CurrentUser() user: AuthUser) {
    return this.items.removeImage(id, imageId, tenantScope(user));
  }
}
