import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from "@nestjs/common";
import { CompanyMemberKind } from "../generated/prisma/client";
import { isSuperAdmin, isValidPhone, normalizePhone, type AppRole } from "@yuzhi/shared";
import * as bcrypt from "bcryptjs";
import { CREDENTIALS_PROVIDER } from "../auth/auth.service";
import { PrismaService } from "../prisma/prisma.module";
import { TRIAL_DAYS, companyGate } from "./tenant";

export interface MemberPermissionInput {
  departmentId?: string | null;
  canQuery?: boolean;
  canInbound?: boolean;
  canOutbound?: boolean;
  canAdjust?: boolean;
  canPurchase?: boolean;
  canSales?: boolean;
  canApprovePurchase?: boolean;
  canApproveSales?: boolean;
  canFinance?: boolean;
  canStocktake?: boolean;
  canTransfer?: boolean;
  canManageOrg?: boolean;
  canManageItems?: boolean;
  warehouseIds?: string[];
}

const FULL_PERMS = {
  canQuery: true,
  canInbound: true,
  canOutbound: true,
  canAdjust: true,
  canPurchase: true,
  canSales: true,
  canApprovePurchase: true,
  canApproveSales: true,
  canFinance: true,
  canStocktake: true,
  canTransfer: true,
  canManageOrg: true,
  canManageItems: true,
};

/**
 * 公司、部门和成员权限。试用 15 天，到期后再宽限 30 天。
 */
@Injectable()
export class CompanyService {
  /**
   * 注入数据库客户端。
   * @param prisma 数据库客户端
   */
  constructor(private readonly prisma: PrismaService) {}

  /**
   * 注册公司，当前用户成为所有者，到期日为 15 天后。
   * @param userId 当前用户
   * @param role 平台角色
   * @param input 公司编码和名称
   */
  async createCompany(userId: string, role: AppRole, input: { code: string; name: string }) {
    if (isSuperAdmin(role)) throw new BadRequestException("超级管理员不需要注册公司");
    const code = input.code.trim();
    const name = input.name.trim();
    if (!code || !name) throw new BadRequestException("请填写公司编码和名称");
    const existingMember = await this.prisma.companyMember.findUnique({ where: { userId } });
    if (existingMember) throw new ConflictException("已经加入公司");
    const duplicated = await this.prisma.company.findUnique({ where: { code } });
    if (duplicated) throw new ConflictException("公司编码已存在");
    const expiresAt = new Date();
    expiresAt.setUTCDate(expiresAt.getUTCDate() + TRIAL_DAYS);
    // 创建公司的人成为所有者（公司管理员），拥有全部业务与组织权限。
    const company = await this.prisma.$transaction(async (tx) => {
      const created = await tx.company.create({
        data: {
          code,
          name,
          enabled: true,
          plan: "trial",
          expiresAt,
          members: { create: { userId, kind: "owner", ...FULL_PERMS } },
        },
      });
      // 与总账 shanghaiDay 一致：按上海时区打开当月期间。
      const day = new Date().toLocaleString("en-CA", { timeZone: "Asia/Shanghai" }).slice(0, 10);
      const year = Number(day.slice(0, 4));
      const month = Number(day.slice(5, 7));
      await tx.fiscalPeriod.create({
        data: { companyId: created.id, year, month, status: "open" },
      });
      return created;
    });
    return this.presentCompany(company);
  }

  /**
   * 读取当前用户所在公司。
   * @param userId 当前用户
   */
  async current(userId: string) {
    const member = await this.prisma.companyMember.findUnique({
      where: { userId },
      include: { company: true, department: true },
    });
    if (!member) return null;
    return { ...this.presentCompany(member.company), department: member.department ? { id: member.department.id, code: member.department.code, name: member.department.name } : null, kind: member.kind };
  }

  /**
   * 平台管理员列出公司，并顺手停用已超过宽限的公司。
   */
  async listForPlatform() {
    const rows = await this.prisma.company.findMany({ orderBy: { createdAt: "desc" }, include: { _count: { select: { members: true } } } });
    const presented = [];
    for (const row of rows) {
      const gated = await this.settle(row);
      presented.push({ ...this.presentCompany(gated), memberCount: row._count.members });
    }
    return presented;
  }

  /**
   * 平台管理员修改启用状态或到期时间。
   * @param id 公司主键
   * @param patch 启用和到期日
   */
  async updateForPlatform(
    id: string,
    patch: { enabled?: boolean; expiresAt?: string; plan?: string; feeRemark?: string },
  ) {
    const company = await this.prisma.company.findUnique({ where: { id } });
    if (!company) throw new NotFoundException("公司不存在");
    const expiresAt = patch.expiresAt ? new Date(patch.expiresAt) : undefined;
    if (expiresAt && Number.isNaN(expiresAt.getTime())) throw new BadRequestException("到期时间不正确");
    const plan = patch.plan?.trim();
    if (plan && !["trial", "standard", "pro"].includes(plan)) throw new BadRequestException("套餐不正确");
    const updated = await this.prisma.company.update({
      where: { id },
      data: {
        enabled: patch.enabled,
        expiresAt,
        plan,
        feeRemark: patch.feeRemark === undefined ? undefined : patch.feeRemark.trim() || null,
      },
    });
    return this.presentCompany(updated);
  }

  /**
   * 部门对外字段。
   */
  private presentDepartment(row: { id: string; code: string; name: string; parentId: string | null }) {
    return { id: row.id, code: row.code, name: row.name, parentId: row.parentId };
  }

  /**
   * 校验父部门同属本公司，且不会造成环。
   */
  private async assertDepartmentParent(companyId: string, id: string | null, parentId: string | null) {
    if (!parentId) return null;
    if (id && parentId === id) throw new BadRequestException("不能将部门设为自己的上级");
    const parent = await this.prisma.department.findFirst({ where: { id: parentId, companyId } });
    if (!parent) throw new BadRequestException("上级部门不存在");
    if (!id) return parentId;
    let cursor: string | null = parentId;
    while (cursor) {
      if (cursor === id) throw new BadRequestException("不能将部门挂到自己的下级下");
      const next: { parentId: string | null } | null = await this.prisma.department.findFirst({
        where: { id: cursor, companyId },
        select: { parentId: true },
      });
      cursor = next?.parentId ?? null;
    }
    return parentId;
  }

  /**
   * 列出本公司部门（含 parentId，前端组树）。
   * @param userId 当前用户
   */
  async listDepartments(userId: string) {
    const member = await this.requireOrg(userId);
    const rows = await this.prisma.department.findMany({ where: { companyId: member.companyId }, orderBy: { code: "asc" } });
    return rows.map((row) => this.presentDepartment(row));
  }

  /**
   * 新建部门。
   */
  async createDepartment(userId: string, input: { code: string; name: string; parentId?: string | null }) {
    const member = await this.requireOrg(userId);
    const code = input.code.trim();
    const name = input.name.trim();
    if (!code || !name) throw new BadRequestException("请填写部门编码和名称");
    const parentId = await this.assertDepartmentParent(member.companyId, null, input.parentId?.trim() || null);
    try {
      const row = await this.prisma.department.create({
        data: { companyId: member.companyId, code, name, parentId },
      });
      return this.presentDepartment(row);
    } catch {
      throw new ConflictException("部门编码已存在");
    }
  }

  /**
   * 修改部门名称或上级。
   */
  async updateDepartment(userId: string, id: string, input: { name?: string; parentId?: string | null }) {
    const member = await this.requireOrg(userId);
    const row = await this.prisma.department.findFirst({ where: { id, companyId: member.companyId } });
    if (!row) throw new NotFoundException("部门不存在");
    const data: { name?: string; parentId?: string | null } = {};
    if (input.name !== undefined) data.name = input.name.trim() || row.name;
    if (input.parentId !== undefined) {
      data.parentId = await this.assertDepartmentParent(member.companyId, id, input.parentId?.trim() || null);
    }
    const updated = await this.prisma.department.update({ where: { id }, data });
    return this.presentDepartment(updated);
  }

  /**
   * 删除没有子部门与人员的部门。
   */
  async deleteDepartment(userId: string, id: string) {
    const member = await this.requireOrg(userId);
    const row = await this.prisma.department.findFirst({
      where: { id, companyId: member.companyId },
      include: { members: true, children: true },
    });
    if (!row) throw new NotFoundException("部门不存在");
    if (row.children.length) throw new BadRequestException("请先删除或移走下级部门");
    if (row.members.length) throw new BadRequestException("部门下还有人员");
    await this.prisma.department.delete({ where: { id } });
    return { id };
  }

  /**
   * 列出公司人员及其权限、仓库范围。
   */
  async listMembers(userId: string) {
    const member = await this.requireOrg(userId);
    const rows = await this.prisma.companyMember.findMany({
      where: { companyId: member.companyId },
      include: { user: true, department: true, warehouses: true },
      orderBy: { user: { phone: "asc" } },
    });
    return rows.map((row) => this.presentMember(row));
  }

  /**
   * 平台管理员按公司查看全部人员（不含超级管理员账号）。
   */
  async listMembersForPlatform(companyId: string) {
    const company = await this.prisma.company.findUnique({ where: { id: companyId } });
    if (!company) throw new NotFoundException("公司不存在");
    const rows = await this.prisma.companyMember.findMany({
      where: { companyId, user: { role: "viewer" } },
      include: { user: true, department: true, warehouses: true },
      orderBy: [{ kind: "asc" }, { user: { phone: "asc" } }],
    });
    return rows.map((row) => this.presentMember(row));
  }

  /**
   * 平台管理员查看尚未加入任何公司的业务账号。
   */
  async listUnassignedUsersForPlatform() {
    const rows = await this.prisma.user.findMany({
      where: { role: "viewer", membership: null },
      orderBy: { phone: "asc" },
    });
    return rows.map((user) => ({
      id: user.id,
      phone: user.phone,
      displayName: user.displayName,
      enabled: user.enabled,
    }));
  }

  /**
   * 平台管理员修改未入公司人员的资料与密码。
   */
  async updateUnassignedUserForPlatform(
    userId: string,
    input: { displayName?: string; phone?: string; password?: string; enabled?: boolean },
  ) {
    const user = await this.prisma.user.findUnique({ where: { id: userId }, include: { membership: true } });
    if (!user || user.role !== "viewer" || user.membership) throw new NotFoundException("人员不存在");
    const displayName = input.displayName?.trim();
    if (input.displayName !== undefined && !displayName) throw new BadRequestException("请填写姓名");
    const phone = input.phone !== undefined ? normalizePhone(input.phone) : undefined;
    if (phone !== undefined) {
      if (!isValidPhone(phone)) throw new BadRequestException("请填写正确的手机号");
      if (phone !== user.phone) {
        const taken = await this.prisma.user.findUnique({ where: { phone } });
        if (taken) throw new ConflictException("该手机号已注册");
      }
    }
    if (input.password !== undefined && input.password.length > 0 && input.password.length < 6) {
      throw new BadRequestException("密码至少 6 位");
    }
    await this.prisma.$transaction(async (tx) => {
      await tx.user.update({
        where: { id: user.id },
        data: {
          displayName: displayName || undefined,
          phone,
          enabled: input.enabled,
        },
      });
      if (phone && phone !== user.phone) {
        await tx.account.updateMany({
          where: { userId: user.id, provider: CREDENTIALS_PROVIDER },
          data: { providerAccountId: phone },
        });
      }
      if (input.password && input.password.length >= 6) {
        const passwordHash = await bcrypt.hash(input.password, 10);
        const updated = await tx.account.updateMany({
          where: { userId: user.id, provider: CREDENTIALS_PROVIDER },
          data: { passwordHash },
        });
        if (!updated.count) {
          await tx.account.create({
            data: {
              userId: user.id,
              provider: CREDENTIALS_PROVIDER,
              providerAccountId: phone ?? user.phone,
              passwordHash,
            },
          });
        }
      }
    });
    const refreshed = await this.prisma.user.findUniqueOrThrow({ where: { id: user.id } });
    return {
      id: refreshed.id,
      phone: refreshed.phone,
      displayName: refreshed.displayName,
      enabled: refreshed.enabled,
    };
  }

  /**
   * 平台管理员列出公司部门。
   */
  async listDepartmentsForPlatform(companyId: string) {
    const company = await this.prisma.company.findUnique({ where: { id: companyId } });
    if (!company) throw new NotFoundException("公司不存在");
    const rows = await this.prisma.department.findMany({ where: { companyId }, orderBy: { code: "asc" } });
    return rows.map((row) => this.presentDepartment(row));
  }

  /**
   * 平台管理员列出公司仓库（用于人员授权范围）。
   */
  async listWarehousesForPlatform(companyId: string) {
    const company = await this.prisma.company.findUnique({ where: { id: companyId } });
    if (!company) throw new NotFoundException("公司不存在");
    const rows = await this.prisma.warehouse.findMany({ where: { companyId }, orderBy: { code: "asc" } });
    return rows.map((row) => ({ id: row.id, code: row.code, name: row.name }));
  }

  /**
   * 平台管理员修改公司人员：姓名、手机号、密码、部门、类型、权限、启停。
   */
  async updateMemberForPlatform(
    companyId: string,
    memberId: string,
    input: MemberPermissionInput & {
      enabled?: boolean;
      kind?: "admin" | "member";
      displayName?: string;
      phone?: string;
      password?: string;
    },
  ) {
    const company = await this.prisma.company.findUnique({ where: { id: companyId } });
    if (!company) throw new NotFoundException("公司不存在");
    const member = await this.prisma.companyMember.findFirst({
      where: { id: memberId, companyId },
      include: { user: true },
    });
    if (!member || member.user.role !== "viewer") throw new NotFoundException("人员不存在");
    // 所有者身份不可变更；允许改部门/姓名等其它字段。

    const displayName = input.displayName?.trim();
    if (input.displayName !== undefined && !displayName) throw new BadRequestException("请填写姓名");
    const phone = input.phone !== undefined ? normalizePhone(input.phone) : undefined;
    if (phone !== undefined) {
      if (!isValidPhone(phone)) throw new BadRequestException("请填写正确的手机号");
      if (phone !== member.user.phone) {
        const taken = await this.prisma.user.findUnique({ where: { phone } });
        if (taken) throw new ConflictException("该手机号已注册");
      }
    }
    if (input.password !== undefined && input.password.length > 0 && input.password.length < 6) {
      throw new BadRequestException("密码至少 6 位");
    }

    await this.assertDepartment(companyId, input.departmentId);
    if (input.warehouseIds) await this.assertWarehouses(companyId, input.warehouseIds);
    const kind = member.kind === "owner" ? "owner" : input.kind === "admin" ? "admin" : input.kind === "member" ? "member" : member.kind;
    const perms = member.kind === "owner" ? FULL_PERMS : this.normalizePerms({ ...member, ...input }, kind);

    await this.prisma.$transaction(async (tx) => {
      if (input.warehouseIds) {
        await tx.memberWarehouse.deleteMany({ where: { memberId: member.id } });
        if (input.warehouseIds.length) {
          await tx.memberWarehouse.createMany({
            data: input.warehouseIds.map((warehouseId) => ({ memberId: member.id, warehouseId })),
          });
        }
      }
      await tx.companyMember.update({
        where: { id: member.id },
        data: {
          departmentId: input.departmentId === undefined ? undefined : input.departmentId || null,
          kind,
          ...perms,
        },
      });
      await tx.user.update({
        where: { id: member.userId },
        data: {
          enabled: input.enabled,
          displayName: displayName || undefined,
          phone,
          canQuery: perms.canQuery,
          canInbound: perms.canInbound,
          canOutbound: perms.canOutbound,
          canPurchase: perms.canPurchase,
          canSales: perms.canSales,
          canFinance: perms.canFinance,
          canApprove: perms.canApprovePurchase || perms.canApproveSales,
        },
      });
      if (phone && phone !== member.user.phone) {
        await tx.account.updateMany({
          where: { userId: member.userId, provider: CREDENTIALS_PROVIDER },
          data: { providerAccountId: phone },
        });
      }
      if (input.password && input.password.length >= 6) {
        const passwordHash = await bcrypt.hash(input.password, 10);
        const updated = await tx.account.updateMany({
          where: { userId: member.userId, provider: CREDENTIALS_PROVIDER },
          data: { passwordHash },
        });
        if (!updated.count) {
          await tx.account.create({
            data: {
              userId: member.userId,
              provider: CREDENTIALS_PROVIDER,
              providerAccountId: phone ?? member.user.phone,
              passwordHash,
            },
          });
        }
      }
    });

    const refreshed = await this.prisma.companyMember.findUniqueOrThrow({
      where: { id: member.id },
      include: { user: true, department: true, warehouses: true },
    });
    return this.presentMember(refreshed);
  }

  /**
   * 公司管理员新建人员账号，并挂到部门和权限上。
   */
  async createMember(
    actorId: string,
    input: MemberPermissionInput & { phone: string; password: string; displayName: string; kind?: "admin" | "member" },
  ) {
    const actor = await this.requireOrg(actorId);
    const phone = normalizePhone(input.phone);
    if (!isValidPhone(phone) || input.password.length < 6 || !input.displayName.trim()) {
      throw new BadRequestException("请填写正确手机号、至少 6 位密码和姓名");
    }
    const exists = await this.prisma.user.findUnique({ where: { phone } });
    if (exists) throw new ConflictException("该手机号已注册");
    await this.assertDepartment(actor.companyId, input.departmentId);
    await this.assertWarehouses(actor.companyId, input.warehouseIds ?? []);
    const kind: CompanyMemberKind = input.kind === "admin" ? "admin" : "member";
    const perms = this.normalizePerms(input, kind);
    const user = await this.prisma.user.create({
      data: {
        phone,
        displayName: input.displayName.trim(),
        role: "viewer",
        enabled: true,
        canQuery: perms.canQuery,
        canInbound: perms.canInbound,
        canOutbound: perms.canOutbound,
        canPurchase: perms.canPurchase,
        canSales: perms.canSales,
        canFinance: perms.canFinance,
        canApprove: perms.canApprovePurchase || perms.canApproveSales,
        accounts: {
          create: {
            provider: CREDENTIALS_PROVIDER,
            providerAccountId: phone,
            passwordHash: await bcrypt.hash(input.password, 10),
          },
        },
        membership: {
          create: {
            companyId: actor.companyId,
            departmentId: input.departmentId || null,
            kind,
            ...perms,
            warehouses: input.warehouseIds?.length ? { create: input.warehouseIds.map((warehouseId) => ({ warehouseId })) } : undefined,
          },
        },
      },
      include: { membership: { include: { user: true, department: true, warehouses: true } } },
    });
    return this.presentMember(user.membership!);
  }

  /**
   * 修改人员部门、权限、可操作仓库和账号启停。所有者权限保持全开。
   */
  async updateMember(actorId: string, memberId: string, input: MemberPermissionInput & { enabled?: boolean; kind?: "admin" | "member" }) {
    const actor = await this.requireOrg(actorId);
    const member = await this.prisma.companyMember.findFirst({
      where: { id: memberId, companyId: actor.companyId },
      include: { user: true },
    });
    if (!member) throw new NotFoundException("人员不存在");
    if (member.userId === actorId && input.enabled === false) throw new BadRequestException("不能停用自己");
    await this.assertDepartment(actor.companyId, input.departmentId);
    if (input.warehouseIds) await this.assertWarehouses(actor.companyId, input.warehouseIds);
    // 所有者身份不可变更；允许改部门/仓库等其它字段。
    const kind = member.kind === "owner" ? "owner" : input.kind === "admin" ? "admin" : input.kind === "member" ? "member" : member.kind;
    const perms = member.kind === "owner" ? FULL_PERMS : this.normalizePerms({ ...member, ...input }, kind);
    await this.prisma.$transaction(async (tx) => {
      if (input.warehouseIds) {
        await tx.memberWarehouse.deleteMany({ where: { memberId: member.id } });
        if (input.warehouseIds.length) {
          await tx.memberWarehouse.createMany({ data: input.warehouseIds.map((warehouseId) => ({ memberId: member.id, warehouseId })) });
        }
      }
      await tx.companyMember.update({
        where: { id: member.id },
        data: {
          departmentId: input.departmentId === undefined ? undefined : input.departmentId || null,
          kind,
          ...perms,
        },
      });
      await tx.user.update({
        where: { id: member.userId },
        data: {
          enabled: input.enabled,
          canQuery: perms.canQuery,
          canInbound: perms.canInbound,
          canOutbound: perms.canOutbound,
          canPurchase: perms.canPurchase,
          canSales: perms.canSales,
          canFinance: perms.canFinance,
          canApprove: perms.canApprovePurchase || perms.canApproveSales,
        },
      });
      await tx.auditLog.create({
        data: {
          companyId: actor.companyId,
          actorId,
          action: "member.permission_update",
          entityType: "company_member",
          entityId: member.id,
          after: { kind, ...perms, enabled: input.enabled },
        },
      });
    });
    const refreshed = await this.prisma.companyMember.findUniqueOrThrow({
      where: { id: member.id },
      include: { user: true, department: true, warehouses: true },
    });
    return this.presentMember(refreshed);
  }

  private async requireOrg(userId: string) {
    const member = await this.prisma.companyMember.findUnique({ where: { userId }, include: { company: true } });
    if (!member) throw new ForbiddenException("还没有加入公司");
    const gate = companyGate(member.company);
    if (!gate.usable) throw new ForbiddenException(gate.pastGrace ? "公司试用和宽限都已结束" : "公司已停用");
    if (member.kind !== "owner" && member.kind !== "admin" && !member.canManageOrg) {
      throw new ForbiddenException("没有组织管理权限");
    }
    return member;
  }

  private async assertDepartment(companyId: string, departmentId?: string | null) {
    if (!departmentId) return;
    const department = await this.prisma.department.findFirst({ where: { id: departmentId, companyId } });
    if (!department) throw new NotFoundException("部门不存在");
  }

  private async assertWarehouses(companyId: string, warehouseIds: string[]) {
    if (!warehouseIds.length) return;
    const rows = await this.prisma.warehouse.findMany({ where: { id: { in: warehouseIds }, companyId } });
    if (rows.length !== warehouseIds.length) throw new BadRequestException("仓库不属于当前公司");
  }

  private normalizePerms(input: MemberPermissionInput, kind: CompanyMemberKind) {
    const manage = kind === "owner" || kind === "admin" || Boolean(input.canManageOrg);
    const manageItems = kind === "owner" || kind === "admin" || Boolean(input.canManageItems);
    return {
      canQuery: input.canQuery ?? true,
      canInbound: Boolean(input.canInbound),
      canOutbound: Boolean(input.canOutbound),
      canAdjust: Boolean(input.canAdjust),
      canPurchase: Boolean(input.canPurchase),
      canSales: Boolean(input.canSales),
      canApprovePurchase: Boolean(input.canApprovePurchase),
      canApproveSales: Boolean(input.canApproveSales),
      canFinance: Boolean(input.canFinance),
      canStocktake: Boolean(input.canStocktake),
      canTransfer: Boolean(input.canTransfer),
      canManageOrg: manage,
      canManageItems: manageItems,
    };
  }

  private async settle<T extends CompanyClockRow>(company: T) {
    const gate = companyGate(company);
    if (gate.pastGrace && company.enabled) {
      return this.prisma.company.update({ where: { id: company.id }, data: { enabled: false } });
    }
    return company;
  }

  private presentCompany(company: CompanyClockRow) {
    const gate = companyGate(company);
    return {
      id: company.id,
      code: company.code,
      name: company.name,
      enabled: company.enabled,
      plan: company.plan,
      feeRemark: company.feeRemark,
      expiresAt: company.expiresAt.toISOString(),
      graceEndsAt: gate.graceEndsAt.toISOString(),
      grace: gate.grace,
      usable: gate.usable,
      createdAt: company.createdAt.toISOString(),
    };
  }

  private presentMember(row: {
    id: string;
    kind: CompanyMemberKind;
    departmentId: string | null;
    department: { id: string; code: string; name: string } | null;
    canQuery: boolean;
    canInbound: boolean;
    canOutbound: boolean;
    canAdjust: boolean;
    canPurchase: boolean;
    canSales: boolean;
    canApprovePurchase: boolean;
    canApproveSales: boolean;
    canFinance: boolean;
    canStocktake: boolean;
    canTransfer: boolean;
    canManageOrg: boolean;
    canManageItems: boolean;
    warehouses: Array<{ warehouseId: string }>;
    user: { id: string; phone: string; displayName: string; enabled: boolean };
  }) {
    return {
      id: row.id,
      kind: row.kind,
      departmentId: row.departmentId,
      department: row.department ? { id: row.department.id, code: row.department.code, name: row.department.name } : null,
      user: { id: row.user.id, phone: row.user.phone, displayName: row.user.displayName, enabled: row.user.enabled },
      canQuery: row.canQuery,
      canInbound: row.canInbound,
      canOutbound: row.canOutbound,
      canAdjust: row.canAdjust,
      canPurchase: row.canPurchase,
      canSales: row.canSales,
      canApprovePurchase: row.canApprovePurchase,
      canApproveSales: row.canApproveSales,
      canFinance: row.canFinance,
      canStocktake: row.canStocktake,
      canTransfer: row.canTransfer,
      canManageOrg: row.canManageOrg,
      canManageItems: row.canManageItems,
      warehouseIds: row.warehouses.map((link) => link.warehouseId),
    };
  }
}

type CompanyClockRow = {
  id: string;
  code: string;
  name: string;
  enabled: boolean;
  plan: string;
  feeRemark: string | null;
  expiresAt: Date;
  createdAt: Date;
};
