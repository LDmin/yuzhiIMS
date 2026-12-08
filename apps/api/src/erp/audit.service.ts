import { Injectable } from "@nestjs/common";
import { Prisma } from "../generated/prisma/client";
import { PrismaService } from "../prisma/prisma.module";

export interface AuditWriteInput {
  actorId?: string | null;
  action: string;
  entityType: string;
  entityId: string;
  before?: Prisma.InputJsonValue | null;
  after?: Prisma.InputJsonValue | null;
}

/**
 * 记录谁在何时对哪张单据做了什么。
 */
@Injectable()
export class AuditService {
  /**
   * 注入数据库客户端。
   * @param prisma 数据库客户端
   */
  constructor(private readonly prisma: PrismaService) {}

  /**
   * 在当前事务里写一条审计记录。
   * @param tx 当前事务或客户端
   * @param input 操作人、动作和前后快照
   */
  async write(tx: Prisma.TransactionClient | PrismaService, input: AuditWriteInput) {
    await tx.auditLog.create({
      data: {
        actorId: input.actorId ?? null,
        action: input.action,
        entityType: input.entityType,
        entityId: input.entityId,
        before: input.before ?? undefined,
        after: input.after ?? undefined,
      },
    });
  }

  /**
   * 最近的审计记录，可按单据类型过滤。
   * @param entityType 实体类型，缺省全部
   * @returns 审计列表
   */
  async list(entityType?: string) {
    const rows = await this.prisma.auditLog.findMany({
      where: entityType ? { entityType } : undefined,
      orderBy: { createdAt: "desc" },
      take: 100,
      include: { actor: true },
    });
    return rows.map((row) => ({
      id: row.id,
      action: row.action,
      entityType: row.entityType,
      entityId: row.entityId,
      before: row.before,
      after: row.after,
      createdAt: row.createdAt.toISOString(),
      actor: row.actor ? { id: row.actor.id, username: row.actor.username, displayName: row.actor.displayName } : null,
    }));
  }
}
