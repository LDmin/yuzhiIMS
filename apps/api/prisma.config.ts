import { defineConfig, env } from "prisma/config";
import { loadRootEnv } from "./src/common/load-env";

loadRootEnv();

export default defineConfig({
  schema: "prisma/schema.prisma",
  datasource: {
    url: env("DATABASE_URL"),
  },
  migrations: {
    path: "prisma/migrations",
    seed: "tsx prisma/seed.ts",
  },
});
