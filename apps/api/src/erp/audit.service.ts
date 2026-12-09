import { Injectable } from "@nestjs/common";
import { requireCompanyId, type TenantScope } from "../company/tenant";
import { Prisma } from "../generated/prisma/client";
import { PrismaService } from "../prisma/prisma.module";

export interface AuditWriteInput {
  companyId?: string | null;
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
   */
  constructor(private readonly prisma: PrismaService) {}

  /**
   * 在当前事务里写一条审计记录。
   */
  async write(tx: Prisma.TransactionClient | PrismaService, input: AuditWriteInput) {
    await tx.auditLog.create({
      data: {
        companyId: input.companyId ?? null,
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
   * 最近的审计记录，按本公司过滤。
   */
  async list(entityType?: string, scope?: TenantScope) {
    const companyId = requireCompanyId(scope);
    const rows = await this.prisma.auditLog.findMany({
      where: {
        companyId,
        ...(entityType ? { entityType } : {}),
      },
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
      actor: row.actor ? { id: row.actor.id, phone: row.actor.phone, displayName: row.actor.displayName } : null,
    }));
  }
}
