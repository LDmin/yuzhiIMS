import { PrismaBetterSqlite3 } from "@prisma/adapter-better-sqlite3";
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
 * 组装 Prisma 7 客户端选项。SQLite 连接通过 better-sqlite3 适配器传入。
 * @returns 带适配器的客户端构造参数
 */
export function prismaClientOptions() {
  return { adapter: new PrismaBetterSqlite3({ url: ensureDatabaseUrl() }) };
}

/**
 * 创建一个可在 Nest 之外使用的 Prisma 客户端，供种子脚本调用。
 * @returns Prisma 客户端
 */
export function createPrismaClient() {
  return new PrismaClient(prismaClientOptions());
}
