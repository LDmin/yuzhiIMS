import { ConflictException, Injectable, NotFoundException } from "@nestjs/common";
import { PrismaService } from "../prisma/prisma.module";

export interface CustomerInput {
  code: string;
  name: string;
  contact?: string;
  paymentTermDays?: number;
}

/**
 * 客户档案。
 */
@Injectable()
export class CustomersService {
  /**
   * 注入数据库客户端。
   * @param prisma 数据库客户端
   */
  constructor(private readonly prisma: PrismaService) {}

  /**
   * 列出客户。
   * @returns 客户列表
   */
  async list() {
    const rows = await this.prisma.customer.findMany({ orderBy: { code: "asc" } });
    return rows.map((row) => ({
      id: row.id,
      code: row.code,
      name: row.name,
      contact: row.contact,
      paymentTermDays: row.paymentTermDays,
    }));
  }

  /**
   * 新建客户。
   * @param input 编码、名称、联系人和账期
   * @returns 新建客户
   */
  async create(input: CustomerInput) {
    const code = input.code.trim();
    const existing = await this.prisma.customer.findUnique({ where: { code } });
    if (existing) throw new ConflictException("客户编码已存在");
    const row = await this.prisma.customer.create({
      data: {
        code,
        name: input.name.trim(),
        contact: input.contact?.trim() || null,
        paymentTermDays: input.paymentTermDays ?? 0,
      },
    });
    return { id: row.id, code: row.code, name: row.name, contact: row.contact, paymentTermDays: row.paymentTermDays };
  }

  /**
   * 更新客户。
   * @param id 客户主键
   * @param patch 要改的字段
   * @returns 更新后的客户
   */
  async update(id: string, patch: Partial<CustomerInput>) {
    const existing = await this.prisma.customer.findUnique({ where: { id } });
    if (!existing) throw new NotFoundException("客户不存在");
    const row = await this.prisma.customer.update({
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
