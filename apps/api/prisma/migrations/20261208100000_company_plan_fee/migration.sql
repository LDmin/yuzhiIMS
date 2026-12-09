-- AlterTable
ALTER TABLE "companies" ADD COLUMN "plan" TEXT NOT NULL DEFAULT 'trial';
ALTER TABLE "companies" ADD COLUMN "fee_remark" TEXT;
