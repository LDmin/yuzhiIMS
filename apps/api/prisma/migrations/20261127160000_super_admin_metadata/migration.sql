-- AlterTable
ALTER TABLE `users` MODIFY `role` ENUM('admin', 'viewer', 'super_admin') NOT NULL;

-- CreateTable
CREATE TABLE `metadata_fields` (
    `id` VARCHAR(191) NOT NULL,
    `target` ENUM('item', 'warehouse', 'supplier') NOT NULL,
    `code` VARCHAR(64) NOT NULL,
    `label` VARCHAR(64) NOT NULL,
    `field_type` ENUM('text', 'number', 'date', 'boolean', 'select') NOT NULL,
    `required` BOOLEAN NOT NULL DEFAULT false,
    `options` JSON NULL,
    `sort_order` INTEGER NOT NULL DEFAULT 0,
    `enabled` BOOLEAN NOT NULL DEFAULT true,
    `description` VARCHAR(255) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `metadata_fields_target_code_key`(`target`, `code`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
