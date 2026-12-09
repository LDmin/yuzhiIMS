-- 账号改为手机号；去掉系统管理员角色，仅保留 viewer / super_admin。

UPDATE "users" SET "role" = 'viewer' WHERE "role" = 'admin';

ALTER TABLE "users" RENAME COLUMN "username" TO "phone";

ALTER TYPE "UserRole" RENAME TO "UserRole_old";
CREATE TYPE "UserRole" AS ENUM ('viewer', 'super_admin');
ALTER TABLE "users" ALTER COLUMN "role" DROP DEFAULT;
ALTER TABLE "users" ALTER COLUMN "role" TYPE "UserRole" USING ("role"::text::"UserRole");
DROP TYPE "UserRole_old";
