import { Prisma } from "../generated/prisma/client";
import { shanghaiDay } from "./dates";

/**
 * 取下一个单据号，格式为前缀-日期-四位序号。序号在同一事务里递增。
 * @param tx 当前事务
 * @param prefix 单据前缀
 * @param at 编号日期，默认现在
 * @returns 单据号
 */
export async function nextDocNo(tx: Prisma.TransactionClient, prefix: string, at = new Date()) {
  const dayKey = shanghaiDay(at).replaceAll("-", "");
  const row = await tx.docSequence.upsert({
    where: { prefix_dayKey: { prefix, dayKey } },
    create: { prefix, dayKey, seq: 1 },
    update: { seq: { increment: 1 } },
  });
  return `${prefix}-${dayKey}-${String(row.seq).padStart(4, "0")}`;
}
