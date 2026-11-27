import { BadRequestException, ConflictException, Injectable, NotFoundException } from "@nestjs/common";
import { MetadataFieldType, MetadataTarget, Prisma } from "../generated/prisma/client";
import { PrismaService } from "../prisma/prisma.module";

const CODE_PATTERN = /^[A-Za-z][A-Za-z0-9_]{0,63}$/;

export interface MetadataFieldInput {
  target: MetadataTarget;
  code: string;
  label: string;
  fieldType: MetadataFieldType;
  required?: boolean;
  options?: string[];
  sortOrder?: number;
  enabled?: boolean;
  description?: string | null;
}

@Injectable()
export class MetadataService {
  /**
   * 注入数据库客户端。
   * @param prisma 数据库客户端
   */
  constructor(private readonly prisma: PrismaService) {}

  /**
   * 列出全部自定义元数据字段，按适用对象和排序号排列。
   * @returns 字段定义列表
   */
  async list() {
    const rows = await this.prisma.metadataField.findMany({
      orderBy: [{ target: "asc" }, { sortOrder: "asc" }, { code: "asc" }],
    });
    return rows.map((row) => this.present(row));
  }

  /**
   * 新建一条自定义元数据字段。
   * @param input 字段定义
   * @returns 保存后的字段
   */
  async create(input: MetadataFieldInput) {
    const data = this.normalize(input);
    try {
      const row = await this.prisma.metadataField.create({ data });
      return this.present(row);
    } catch (error) {
      this.rethrowDuplicate(error);
    }
  }

  /**
   * 更新一条自定义元数据字段。未提交的字段保持原值。
   * @param id 字段主键
   * @param input 要修改的内容
   * @returns 更新后的字段
   */
  async update(id: string, input: Partial<MetadataFieldInput>) {
    const current = await this.prisma.metadataField.findUnique({ where: { id } });
    if (!current) throw new NotFoundException("元数据不存在");
    const data = this.normalize({
      target: input.target ?? current.target,
      code: input.code ?? current.code,
      label: input.label ?? current.label,
      fieldType: input.fieldType ?? current.fieldType,
      required: input.required ?? current.required,
      options: input.options ?? this.readOptions(current.options),
      sortOrder: input.sortOrder ?? current.sortOrder,
      enabled: input.enabled ?? current.enabled,
      description: input.description === undefined ? current.description : input.description,
    });
    try {
      const row = await this.prisma.metadataField.update({ where: { id }, data });
      return this.present(row);
    } catch (error) {
      this.rethrowDuplicate(error);
    }
  }

  /**
   * 删除一条自定义元数据字段。
   * @param id 字段主键
   * @returns 删除结果
   */
  async remove(id: string) {
    try {
      await this.prisma.metadataField.delete({ where: { id } });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2025") {
        throw new NotFoundException("元数据不存在");
      }
      throw error;
    }
    return { ok: true };
  }

  /**
   * 校验编码和选项，并整理成可写入数据库的字段。
   * @param input 字段定义
   * @returns Prisma 写入数据
   */
  private normalize(input: MetadataFieldInput): Prisma.MetadataFieldCreateInput {
    const code = input.code.trim();
    const label = input.label.trim();
    if (!CODE_PATTERN.test(code)) {
      throw new BadRequestException("编码需以字母开头，只能包含字母、数字和下划线");
    }
    if (!label) throw new BadRequestException("名称不能为空");
    const options = (input.options ?? []).map((item) => item.trim()).filter(Boolean);
    if (input.fieldType === "select" && options.length === 0) {
      throw new BadRequestException("下拉字段至少需要一个选项");
    }
    const description = input.description?.trim() || null;
    return {
      target: input.target,
      code,
      label,
      fieldType: input.fieldType,
      required: input.required ?? false,
      options: input.fieldType === "select" ? options : Prisma.DbNull,
      sortOrder: input.sortOrder ?? 0,
      enabled: input.enabled ?? true,
      description,
    };
  }

  /**
   * 把数据库里的 JSON 选项还原成字符串数组。
   * @param value 选项 JSON
   * @returns 选项文本
   */
  private readOptions(value: Prisma.JsonValue | null) {
    if (!Array.isArray(value)) return [];
    return value.filter((item): item is string => typeof item === "string");
  }

  /**
   * 把字段记录转成接口返回结构。
   * @param row 数据库记录
   * @returns 前端使用的字段定义
   */
  private present(row: {
    id: string;
    target: MetadataTarget;
    code: string;
    label: string;
    fieldType: MetadataFieldType;
    required: boolean;
    options: Prisma.JsonValue | null;
    sortOrder: number;
    enabled: boolean;
    description: string | null;
  }) {
    return {
      id: row.id,
      target: row.target,
      code: row.code,
      label: row.label,
      fieldType: row.fieldType,
      required: row.required,
      options: this.readOptions(row.options),
      sortOrder: row.sortOrder,
      enabled: row.enabled,
      description: row.description,
    };
  }

  /**
   * 同一适用对象下编码重复时返回 409。
   * @param error 数据库异常
   */
  private rethrowDuplicate(error: unknown): never {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      throw new ConflictException("同一对象下编码不能重复");
    }
    throw error;
  }
}
