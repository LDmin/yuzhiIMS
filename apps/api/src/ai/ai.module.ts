import { Module } from "@nestjs/common";
import { ErpModule } from "../erp/erp.module";
import { InventoryModule } from "../inventory/inventory.module";
import { ItemsModule } from "../items/items.module";
import { PlanningModule } from "../planning/planning.module";
import { AiController } from "./ai.controller";
import { AiService } from "./ai.service";
import { EvalController } from "./eval/eval.controller";
import { EvalService } from "./eval/eval.service";
import { PromptController } from "./prompt.controller";
import { PromptService } from "./prompt.service";

@Module({
  imports: [ItemsModule, InventoryModule, PlanningModule, ErpModule],
  controllers: [AiController, EvalController, PromptController],
  providers: [AiService, EvalService, PromptService],
})
export class AiModule {}
