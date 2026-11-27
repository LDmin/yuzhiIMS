import { existsSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";

/**
 * 从起始目录向上找到 pnpm workspace 根目录。
 * @param start 起始目录，默认是当前工作目录
 * @returns 仓库根目录；找不到工作区标记时退回起始目录
 */
export function repoRoot(start = process.cwd()): string {
  let current = resolve(start);
  for (;;) {
    if (existsSync(resolve(current, "pnpm-workspace.yaml"))) return current;
    const parent = dirname(current);
    if (parent === current) return resolve(start);
    current = parent;
  }
}

/**
 * 根目录 `.env` 的绝对路径。
 * @param start 向上查找仓库根目录的起点
 * @returns `.env` 路径
 */
export function rootEnvPath(start = process.cwd()): string {
  return resolve(repoRoot(start), ".env");
}

/**
 * 把根目录 `.env` 读进进程环境。已存在的变量不覆盖。
 * @param start 向上查找仓库根目录的起点
 */
export function loadRootEnv(start = process.cwd()): void {
  const file = rootEnvPath(start);
  if (!existsSync(file)) return;
  const text = readFileSync(file, "utf8");
  for (const line of text.split("\n")) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#") || !trimmed.includes("=")) continue;
    const index = trimmed.indexOf("=");
    const key = trimmed.slice(0, index).trim();
    const value = trimmed.slice(index + 1).trim().replace(/^"|"$/g, "");
    if (key && !process.env[key]) process.env[key] = value;
  }
}
