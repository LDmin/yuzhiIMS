import { ConflictException, Injectable, NotFoundException } from "@nestjs/common";
import * as bcrypt from "bcryptjs";
import { CREDENTIALS_PROVIDER } from "../auth/auth.service";
import { PrismaService } from "../prisma/prisma.module";

export interface StaffInput {
  username: string;
  password: string;
  displayName: string;
  canQuery?: boolean;
  canInbound?: boolean;
  canOutbound?: boolean;
  canPurchase?: boolean;
  canSales?: boolean;
  canFinance?: boolean;
  canApprove?: boolean;
}

export interface StaffPatch {
  enabled?: boolean;
  canQuery?: boolean;
  canInbound?: boolean;
  canOutbound?: boolean;
  canPurchase?: boolean;
  canSales?: boolean;
  canFinance?: boolean;
  canApprove?: boolean;
}

/**
 * 管理前台查询员，以及他们的查询、入库和出库开关。
 */
@Injectable()
export class UsersService {
  /**
   * 注入数据库客户端。
   * @param prisma 数据库客户端
   */
  constructor(private readonly prisma: PrismaService) {}

  /**
   * 列出全部查询员。
   * @returns 不含密码的查询员列表
   */
  async list() {
    const users = await this.prisma.user.findMany({
      where: { role: "viewer" },
      orderBy: { createdAt: "asc" },
    });
    return users.map(presentStaff);
  }

  /**
   * 新建一个查询员，并写入本地 credentials 账号。
   * @param input 账号、密码、姓名和三项权限
   * @returns 新建后的查询员
   */
  async create(input: StaffInput) {
    const username = input.username.trim();
    const existing = await this.prisma.user.findUnique({ where: { username } });
    if (existing) throw new ConflictException("账号已存在");
    const user = await this.prisma.user.create({
      data: {
        username,
        displayName: input.displayName.trim(),
        role: "viewer",
        enabled: true,
        canQuery: input.canQuery ?? true,
        canInbound: input.canInbound ?? false,
        canOutbound: input.canOutbound ?? false,
        canPurchase: input.canPurchase ?? false,
        canSales: input.canSales ?? false,
        canFinance: input.canFinance ?? false,
        canApprove: input.canApprove ?? false,
        accounts: {
          create: {
            provider: CREDENTIALS_PROVIDER,
            providerAccountId: username,
            passwordHash: await bcrypt.hash(input.password, 10),
          },
        },
      },
    });
    return presentStaff(user);
  }

  /**
   * 修改查询员的启用状态或三项权限。
   * @param id 用户主键
   * @param patch 要改的开关
   * @returns 更新后的查询员
   */
  async update(id: string, patch: StaffPatch) {
    const user = await this.prisma.user.findUnique({ where: { id } });
    if (!user || user.role !== "viewer") throw new NotFoundException("查询员不存在");
    const updated = await this.prisma.user.update({
      where: { id },
      data: {
        enabled: patch.enabled,
        canQuery: patch.canQuery,
        canInbound: patch.canInbound,
        canOutbound: patch.canOutbound,
        canPurchase: patch.canPurchase,
        canSales: patch.canSales,
        canFinance: patch.canFinance,
        canApprove: patch.canApprove,
      },
    });
    return presentStaff(updated);
  }
}

/**
 * 去掉密码后返回查询员资料。
 * @param user 数据库中的查询员
 * @returns 页面上使用的资料
 */
function presentStaff(user: {
  id: string;
  username: string;
  displayName: string;
  enabled: boolean;
  canQuery: boolean;
  canInbound: boolean;
  canOutbound: boolean;
  canPurchase: boolean;
  canSales: boolean;
  canFinance: boolean;
  canApprove: boolean;
}) {
  return {
    id: user.id,
    username: user.username,
    displayName: user.displayName,
    enabled: user.enabled,
    canQuery: user.canQuery,
    canInbound: user.canInbound,
    canOutbound: user.canOutbound,
    canPurchase: user.canPurchase,
    canSales: user.canSales,
    canFinance: user.canFinance,
    canApprove: user.canApprove,
  };
}
