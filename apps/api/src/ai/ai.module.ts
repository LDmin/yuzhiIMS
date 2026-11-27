import { Module } from "@nestjs/common";
import { InventoryModule } from "../inventory/inventory.module";
import { ItemsModule } from "../items/items.module";
import { AiController } from "./ai.controller";
import { AiService } from "./ai.service";

@Module({
  imports: [ItemsModule, InventoryModule],
  controllers: [AiController],
  providers: [AiService],
})
export class AiModule {}
