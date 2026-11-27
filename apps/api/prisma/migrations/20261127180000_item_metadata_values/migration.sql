-- CreateTable
CREATE TABLE `metadata_values` (
    `id` VARCHAR(191) NOT NULL,
    `field_id` VARCHAR(191) NOT NULL,
    `item_id` VARCHAR(191) NOT NULL,
    `value` TEXT NOT NULL,

    UNIQUE INDEX `metadata_values_field_id_item_id_key`(`field_id`, `item_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `metadata_values` ADD CONSTRAINT `metadata_values_field_id_fkey` FOREIGN KEY (`field_id`) REFERENCES `metadata_fields`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `metadata_values` ADD CONSTRAINT `metadata_values_item_id_fkey` FOREIGN KEY (`item_id`) REFERENCES `items`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
