import { BadRequestException, ConflictException, Injectable, NotFoundException } from "@nestjs/common";
import { assertTenantCompany, companyWhere, requireCompanyId, type TenantScope } from "../company/tenant";
import { GroupType, Prisma } from "../generated/prisma/client";
import { PrismaService } from "../prisma/prisma.module";

const CODE_PATTERN = /^[A-Za-z][A-Za-z0-9_]{0,63}$/;

@Injectable()
export class GroupsService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * 列出分组。商品分类对应 type=seasonal。
   * @param type 可选类型过滤
   * @param scope 租户范围
   */
  async list(type?: GroupType, scope?: TenantScope) {
    const rows = await this.prisma.itemGroup.findMany({
      where: { ...companyWhere(scope), ...(type ? { type } : {}) },
      orderBy: [{ type: "asc" }, { code: "asc" }],
      include: { _count: { select: { members: true } } },
    });
    return rows.map((row) => ({
      id: row.id,
      code: row.code,
      name: row.name,
      type: row.type,
      memberCount: row._count.members,
    }));
  }

  /**
   * 新建分组。seasonal 分类会附带默认季节指数。
   */
  async create(input: { code: string; name: string; type?: GroupType }, scope?: TenantScope) {
    const companyId = requireCompanyId(scope);
    const code = this.normalizeCode(input.code);
    const name = input.name.trim();
    if (!name) throw new BadRequestException("名称不能为空");
    const type = input.type ?? "seasonal";
    try {
      const row = await this.prisma.$transaction(async (tx) => {
        const group = await tx.itemGroup.create({ data: { companyId, code, name, type } });
        if (type === "seasonal") {
          await tx.seasonalIndex.createMany({
            data: Array.from({ length: 53 }, (_, index) => ({
              groupId: group.id,
              seasonKey: index + 1,
              indexValue: 1,
            })),
          });
        }
        return group;
      });
      return { id: row.id, code: row.code, name: row.name, type: row.type, memberCount: 0 };
    } catch (error) {
      this.rethrowDuplicate(error);
    }
  }

  /**
   * 更新分组编码或名称。
   */
  async update(id: string, input: { code?: string; name?: string }, scope?: TenantScope) {
    const current = await this.prisma.itemGroup.findUnique({
      where: { id },
      include: { _count: { select: { members: true } } },
    });
    if (!current) throw new NotFoundException("分类不存在");
    assertTenantCompany(scope, current.companyId);
    const code = input.code !== undefined ? this.normalizeCode(input.code) : current.code;
    const name = input.name !== undefined ? input.name.trim() : current.name;
    if (!name) throw new BadRequestException("名称不能为空");
    try {
      const row = await this.prisma.itemGroup.update({ where: { id }, data: { code, name } });
      return {
        id: row.id,
        code: row.code,
        name: row.name,
        type: row.type,
        memberCount: current._count.members,
      };
    } catch (error) {
      this.rethrowDuplicate(error);
    }
  }

  /**
   * 删除分组。仍有物料时拒绝删除。
   */
  async remove(id: string, scope?: TenantScope) {
    const current = await this.prisma.itemGroup.findUnique({
      where: { id },
      include: { _count: { select: { members: true } } },
    });
    if (!current) throw new NotFoundException("分类不存在");
    assertTenantCompany(scope, current.companyId);
    if (current._count.members > 0) {
      throw new BadRequestException(`还有 ${current._count.members} 个物料使用该分类，请先改绑后再删除`);
    }
    await this.prisma.$transaction(async (tx) => {
      await tx.seasonalIndex.deleteMany({ where: { groupId: id } });
      await tx.itemGroup.delete({ where: { id } });
    });
    return { ok: true };
  }

  private normalizeCode(raw: string) {
    const code = raw.trim();
    if (!CODE_PATTERN.test(code)) {
      throw new BadRequestException("编码需以字母开头，仅字母数字和下划线");
    }
    return code.toUpperCase();
  }

  private rethrowDuplicate(error: unknown): never {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      throw new ConflictException("编码已存在");
    }
    throw error;
  }
}
