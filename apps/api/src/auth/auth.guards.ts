import { CanActivate, ExecutionContext, ForbiddenException, Injectable } from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import { AuthGuard } from "@nestjs/passport";
import { isAdminRole } from "@yuzhi/shared";
import { AuthUser, IS_PUBLIC, ROLES_KEY, STAFF_KEY, StaffPermission } from "./auth.decorators";

@Injectable()
export class JwtAuthGuard extends AuthGuard("jwt") {
  /**
   * 注入元数据读取器，用于识别公开接口。
   * @param reflector Nest 元数据反射器
   */
  constructor(private readonly reflector: Reflector) {
    super();
  }

  /**
   * 公开接口直接放行，其余接口校验 JWT。
   * @param context 当前请求上下文
   * @returns 是否允许继续
   */
  canActivate(context: ExecutionContext) {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPublic) return true;
    return super.canActivate(context);
  }
}

@Injectable()
export class RolesGuard implements CanActivate {
  /**
   * 注入元数据读取器，用于识别接口要求的角色。
   * @param reflector Nest 元数据反射器
   */
  constructor(private readonly reflector: Reflector) {}

  /**
   * 角色不匹配时返回 403。超级管理员同时满足管理员要求。
   * 查询员还要满足接口声明的查询、入库或出库权限之一。
   * @param context 当前请求上下文
   * @returns 是否允许继续
   */
  canActivate(context: ExecutionContext): boolean {
    const roles = this.reflector.getAllAndOverride<string[]>(ROLES_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    const user = context.switchToHttp().getRequest().user as AuthUser | undefined;
    if (roles?.length) {
      const allowed = Boolean(user?.role && roles.includes(user.role));
      const superAdminActsAsAdmin = user?.role === "super_admin" && roles.includes("admin");
      if (!allowed && !superAdminActsAsAdmin) {
        throw new ForbiddenException("没有权限执行此操作");
      }
    }
    const perms = this.reflector.getAllAndOverride<StaffPermission[]>(STAFF_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (!perms?.length) return true;
    const staff = context.switchToHttp().getRequest().user as AuthUser | undefined;
    if (staff && isAdminRole(staff.role)) return true;
    const granted = Boolean(
      staff &&
        perms.some(
          (perm) =>
            (perm === "query" && staff.canQuery) ||
            (perm === "inbound" && staff.canInbound) ||
            (perm === "outbound" && staff.canOutbound) ||
            (perm === "purchase" && staff.canPurchase) ||
            (perm === "sales" && staff.canSales) ||
            (perm === "finance" && staff.canFinance) ||
            (perm === "approve" && staff.canApprove) ||
            (perm === "approve_purchase" && staff.canApprovePurchase) ||
            (perm === "approve_sales" && staff.canApproveSales) ||
            (perm === "adjust" && staff.canAdjust) ||
            (perm === "stocktake" && staff.canStocktake) ||
            (perm === "transfer" && staff.canTransfer) ||
            (perm === "org" && staff.canManageOrg),
        ),
    );
    if (!granted) throw new ForbiddenException("没有权限执行此操作");
    return true;
  }
}
