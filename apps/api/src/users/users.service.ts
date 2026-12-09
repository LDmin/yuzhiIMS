import { BadRequestException, ConflictException, Injectable, NotFoundException } from "@nestjs/common";
import * as bcrypt from "bcryptjs";
import { isValidPhone, normalizePhone } from "@yuzhi/shared";
import { CREDENTIALS_PROVIDER } from "../auth/auth.service";
import { PrismaService } from "../prisma/prisma.module";

export interface PlatformUserInput {
  phone: string;
  password: string;
  displayName: string;
}

export interface PlatformUserPatch {
  enabled?: boolean;
  displayName?: string;
}

/**
 * 超级管理员维护平台账号（仅 super_admin）。
 */
@Injectable()
export class UsersService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * 列出平台超级管理员。
   */
  async list() {
    const users = await this.prisma.user.findMany({
      where: { role: "super_admin" },
      orderBy: { createdAt: "asc" },
    });
    return users.map(presentPlatformUser);
  }

  /**
   * 新建超级管理员账号（手机号）。
   */
  async create(input: PlatformUserInput) {
    const phone = normalizePhone(input.phone);
    if (!isValidPhone(phone)) throw new BadRequestException("请填写正确的手机号");
    if (input.password.length < 6 || !input.displayName.trim()) throw new BadRequestException("请填写至少 6 位密码和姓名");
    const existing = await this.prisma.user.findUnique({ where: { phone } });
    if (existing) throw new ConflictException("该手机号已注册");
    const user = await this.prisma.user.create({
      data: {
        phone,
        displayName: input.displayName.trim(),
        role: "super_admin",
        enabled: true,
        canQuery: true,
        accounts: {
          create: {
            provider: CREDENTIALS_PROVIDER,
            providerAccountId: phone,
            passwordHash: await bcrypt.hash(input.password, 10),
          },
        },
      },
    });
    return presentPlatformUser(user);
  }

  /**
   * 修改超级管理员启停或姓名。
   */
  async update(id: string, patch: PlatformUserPatch) {
    const user = await this.prisma.user.findUnique({ where: { id } });
    if (!user || user.role !== "super_admin") throw new NotFoundException("账号不存在");
    const updated = await this.prisma.user.update({
      where: { id },
      data: {
        enabled: patch.enabled,
        displayName: patch.displayName?.trim() || undefined,
      },
    });
    return presentPlatformUser(updated);
  }
}

function presentPlatformUser(user: { id: string; phone: string; displayName: string; enabled: boolean }) {
  return {
    id: user.id,
    phone: user.phone,
    displayName: user.displayName,
    enabled: user.enabled,
  };
}
