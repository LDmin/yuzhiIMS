import { ConflictException, Injectable, NotFoundException } from "@nestjs/common";
import { assertTenantCompany, companyWhere, requireCompanyId, type TenantScope } from "../company/tenant";
import { PrismaService } from "../prisma/prisma.module";

export interface SupplierInput {
  code: string;
  name: string;
  contact?: string;
  paymentTermDays?: number;
}

/**
 * 供应商档案。
 */
@Injectable()
export class SuppliersService {
  /**
   * 注入数据库客户端。
   * @param prisma 数据库客户端
   */
  constructor(private readonly prisma: PrismaService) {}

  /**
   * 列出本公司供应商。
   * @param scope 租户范围
   * @returns 供应商列表
   */
  async list(scope?: TenantScope) {
    const rows = await this.prisma.supplier.findMany({
      where: companyWhere(scope),
      orderBy: { code: "asc" },
    });
    return rows.map((row) => ({
      id: row.id,
      code: row.code,
      name: row.name,
      contact: row.contact,
      paymentTermDays: row.paymentTermDays,
    }));
  }

  /**
   * 新建供应商。
   * @param input 编码、名称、联系人和账期
   * @param scope 租户范围
   * @returns 新建供应商
   */
  async create(input: SupplierInput, scope?: TenantScope) {
    const companyId = requireCompanyId(scope);
    const code = input.code.trim();
    const existing = await this.prisma.supplier.findUnique({
      where: { companyId_code: { companyId, code } },
    });
    if (existing) throw new ConflictException("供应商编码已存在");
    const row = await this.prisma.supplier.create({
      data: {
        companyId,
        code,
        name: input.name.trim(),
        contact: input.contact?.trim() || null,
        paymentTermDays: input.paymentTermDays ?? 0,
      },
    });
    return { id: row.id, code: row.code, name: row.name, contact: row.contact, paymentTermDays: row.paymentTermDays };
  }

  /**
   * 更新供应商。
   * @param id 供应商主键
   * @param patch 要改的字段
   * @param scope 租户范围
   * @returns 更新后的供应商
   */
  async update(id: string, patch: Partial<SupplierInput>, scope?: TenantScope) {
    const existing = await this.prisma.supplier.findUnique({ where: { id } });
    if (!existing) throw new NotFoundException("供应商不存在");
    assertTenantCompany(scope, existing.companyId);
    const row = await this.prisma.supplier.update({
      where: { id },
      data: {
        name: patch.name?.trim(),
        contact: patch.contact === undefined ? undefined : patch.contact.trim() || null,
        paymentTermDays: patch.paymentTermDays,
      },
    });
    return { id: row.id, code: row.code, name: row.name, contact: row.contact, paymentTermDays: row.paymentTermDays };
  }
}
