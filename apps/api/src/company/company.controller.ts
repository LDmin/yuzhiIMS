import { Body, Controller, Delete, Get, Param, Patch, Post, UseGuards } from "@nestjs/common";
import { IsArray, IsBoolean, IsIn, IsOptional, IsString, MinLength } from "class-validator";
import { AuthUser, CurrentUser, Roles, Staff } from "../auth/auth.decorators";
import { JwtAuthGuard, RolesGuard } from "../auth/auth.guards";
import { CompanyService } from "./company.service";

class CreateCompanyDto {
  @IsString()
  @MinLength(1)
  code: string;

  @IsString()
  @MinLength(1)
  name: string;
}

class DepartmentDto {
  @IsString()
  @MinLength(1)
  code: string;

  @IsString()
  @MinLength(1)
  name: string;
}

class DepartmentPatchDto {
  @IsOptional()
  @IsString()
  name?: string;
}

class MemberDto {
  @IsString()
  @MinLength(2)
  username: string;

  @IsString()
  @MinLength(6)
  password: string;

  @IsString()
  @MinLength(1)
  displayName: string;

  @IsOptional()
  @IsIn(["admin", "member"])
  kind?: "admin" | "member";

  @IsOptional()
  @IsString()
  departmentId?: string;

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  warehouseIds?: string[];

  @IsOptional() @IsBoolean() canQuery?: boolean;
  @IsOptional() @IsBoolean() canInbound?: boolean;
  @IsOptional() @IsBoolean() canOutbound?: boolean;
  @IsOptional() @IsBoolean() canAdjust?: boolean;
  @IsOptional() @IsBoolean() canPurchase?: boolean;
  @IsOptional() @IsBoolean() canSales?: boolean;
  @IsOptional() @IsBoolean() canApprovePurchase?: boolean;
  @IsOptional() @IsBoolean() canApproveSales?: boolean;
  @IsOptional() @IsBoolean() canFinance?: boolean;
  @IsOptional() @IsBoolean() canStocktake?: boolean;
  @IsOptional() @IsBoolean() canTransfer?: boolean;
  @IsOptional() @IsBoolean() canManageOrg?: boolean;
}

class MemberPatchDto {
  @IsOptional() @IsBoolean() enabled?: boolean;
  @IsOptional() @IsIn(["admin", "member"]) kind?: "admin" | "member";
  @IsOptional() @IsString() departmentId?: string;
  @IsOptional() @IsArray() @IsString({ each: true }) warehouseIds?: string[];
  @IsOptional() @IsBoolean() canQuery?: boolean;
  @IsOptional() @IsBoolean() canInbound?: boolean;
  @IsOptional() @IsBoolean() canOutbound?: boolean;
  @IsOptional() @IsBoolean() canAdjust?: boolean;
  @IsOptional() @IsBoolean() canPurchase?: boolean;
  @IsOptional() @IsBoolean() canSales?: boolean;
  @IsOptional() @IsBoolean() canApprovePurchase?: boolean;
  @IsOptional() @IsBoolean() canApproveSales?: boolean;
  @IsOptional() @IsBoolean() canFinance?: boolean;
  @IsOptional() @IsBoolean() canStocktake?: boolean;
  @IsOptional() @IsBoolean() canTransfer?: boolean;
  @IsOptional() @IsBoolean() canManageOrg?: boolean;
}

class PlatformCompanyDto {
  @IsOptional() @IsBoolean() enabled?: boolean;
  @IsOptional() @IsString() expiresAt?: string;
}

@Controller()
@UseGuards(JwtAuthGuard, RolesGuard)
export class CompanyController {
  /**
   * 注入公司服务。
   * @param companies 公司服务
   */
  constructor(private readonly companies: CompanyService) {}

  /**
   * 当前用户注册自己的公司。
   */
  @Post("companies")
  createCompany(@CurrentUser() user: AuthUser, @Body() dto: CreateCompanyDto) {
    return this.companies.createCompany(user.id, user.role, dto);
  }

  /**
   * 当前所在公司。
   */
  @Get("companies/current")
  current(@CurrentUser() user: AuthUser) {
    return this.companies.current(user.id);
  }

  /**
   * 平台管理员查看公司试用和停用状态。
   */
  @Roles("admin")
  @Get("platform/companies")
  listPlatform() {
    return this.companies.listForPlatform();
  }

  /**
   * 平台管理员修改公司启用状态和到期时间。
   */
  @Roles("admin")
  @Patch("platform/companies/:id")
  updatePlatform(@Param("id") id: string, @Body() dto: PlatformCompanyDto) {
    return this.companies.updateForPlatform(id, dto);
  }

  @Staff("org")
  @Get("company/departments")
  departments(@CurrentUser() user: AuthUser) {
    return this.companies.listDepartments(user.id);
  }

  @Staff("org")
  @Post("company/departments")
  createDepartment(@CurrentUser() user: AuthUser, @Body() dto: DepartmentDto) {
    return this.companies.createDepartment(user.id, dto);
  }

  @Staff("org")
  @Patch("company/departments/:id")
  updateDepartment(@CurrentUser() user: AuthUser, @Param("id") id: string, @Body() dto: DepartmentPatchDto) {
    return this.companies.updateDepartment(user.id, id, dto);
  }

  @Staff("org")
  @Delete("company/departments/:id")
  deleteDepartment(@CurrentUser() user: AuthUser, @Param("id") id: string) {
    return this.companies.deleteDepartment(user.id, id);
  }

  @Staff("org")
  @Get("company/members")
  members(@CurrentUser() user: AuthUser) {
    return this.companies.listMembers(user.id);
  }

  @Staff("org")
  @Post("company/members")
  createMember(@CurrentUser() user: AuthUser, @Body() dto: MemberDto) {
    return this.companies.createMember(user.id, dto);
  }

  @Staff("org")
  @Patch("company/members/:id")
  updateMember(@CurrentUser() user: AuthUser, @Param("id") id: string, @Body() dto: MemberPatchDto) {
    return this.companies.updateMember(user.id, id, dto);
  }
}
