ALTER TABLE `users`
    ADD COLUMN `enabled` BOOLEAN NOT NULL DEFAULT true,
    ADD COLUMN `can_query` BOOLEAN NOT NULL DEFAULT true,
    ADD COLUMN `can_inbound` BOOLEAN NOT NULL DEFAULT false,
    ADD COLUMN `can_outbound` BOOLEAN NOT NULL DEFAULT false;

UPDATE `users`
SET `can_inbound` = true, `can_outbound` = true
WHERE `role` IN ('admin', 'super_admin');
