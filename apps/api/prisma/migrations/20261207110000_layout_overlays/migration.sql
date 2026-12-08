-- AlterTable
ALTER TABLE "warehouse_layouts" ADD COLUMN "allow_outside" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "warehouse_layouts" ADD COLUMN "default_rack_width" INTEGER NOT NULL DEFAULT 200;
ALTER TABLE "warehouse_layouts" ADD COLUMN "default_rack_height" INTEGER NOT NULL DEFAULT 90;
ALTER TABLE "warehouse_layouts" ADD COLUMN "default_zone_width" INTEGER NOT NULL DEFAULT 160;
ALTER TABLE "warehouse_layouts" ADD COLUMN "default_zone_height" INTEGER NOT NULL DEFAULT 140;
ALTER TABLE "warehouse_layouts" ADD COLUMN "overlays" JSONB NOT NULL DEFAULT '[]';
