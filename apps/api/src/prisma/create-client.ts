import { PrismaPg } from "@prisma/adapter-pg";
import { loadRootEnv } from "../common/load-env";
import { PrismaClient } from "../generated/prisma/client";

/**
 * 读取数据库连接串。进程环境没有时，从仓库根目录的 .env 补齐。
 * @returns DATABASE_URL
 */
function ensureDatabaseUrl() {
  if (!process.env.DATABASE_URL) loadRootEnv();
  if (!process.env.DATABASE_URL) throw new Error("缺少 DATABASE_URL");
  return process.env.DATABASE_URL;
}

/**
 * 组装 Prisma 7 客户端选项。PostgreSQL 连接通过 pg 适配器传入。
 * 远程库 RTT 较高时，默认 5s 交互事务容易在收货/发货过账中超时。
 */
export function prismaClientOptions() {
  return {
    adapter: new PrismaPg({ connectionString: ensureDatabaseUrl() }),
    transactionOptions: {
      maxWait: 15_000,
      timeout: 30_000,
    },
  };
}

/**
 * 创建一个可在 Nest 之外使用的 Prisma 客户端，供种子脚本调用。
 * @returns Prisma 客户端
 */
export function createPrismaClient() {
  return new PrismaClient(prismaClientOptions());
}
