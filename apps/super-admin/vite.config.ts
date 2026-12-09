import { existsSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig, loadEnv } from "vite";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";

/**
 * 从配置文件所在目录向上找到仓库根目录。
 * @param start 起始目录
 * @returns 含 pnpm-workspace.yaml 的目录
 */
function repoRoot(start: string): string {
  let current = resolve(start);
  for (;;) {
    if (existsSync(resolve(current, "pnpm-workspace.yaml"))) return current;
    const parent = dirname(current);
    if (parent === current) return start;
    current = parent;
  }
}

const root = repoRoot(fileURLToPath(new URL(".", import.meta.url)));

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, root, "");
  const apiPort = env.PORT || "3000";
  return {
    envDir: root,
    plugins: [react(), tailwindcss()],
    resolve: {
      alias: {
        "@yuzhi/shared": fileURLToPath(new URL("../../packages/shared/src/index.ts", import.meta.url)),
      },
    },
    server: {
      host: "127.0.0.1",
      port: Number(env.SUPER_ADMIN_PORT || 5175),
      proxy: { "/api": { target: `http://127.0.0.1:${apiPort}`, timeout: 300_000, proxyTimeout: 300_000 } },
    },
  };
});
