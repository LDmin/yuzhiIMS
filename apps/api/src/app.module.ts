import { Module } from "@nestjs/common";
import { ConfigModule } from "@nestjs/config";
import { rootEnvPath } from "./common/load-env";
import { AiModule } from "./ai/ai.module";
import { AuthModule } from "./auth/auth.module";
import { CompanyModule } from "./company/company.module";
import { ErpModule } from "./erp/erp.module";
import { GroupsModule } from "./groups/groups.module";
import { HealthController } from "./health.controller";
import { InventoryModule } from "./inventory/inventory.module";
import { ItemsModule } from "./items/items.module";
import { MetadataModule } from "./metadata/metadata.module";
import { PlanningModule } from "./planning/planning.module";
import { PrismaModule } from "./prisma/prisma.module";
import { UsersModule } from "./users/users.module";

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true, envFilePath: rootEnvPath() }),
    PrismaModule,
    AuthModule,
    CompanyModule,
    ItemsModule,
    GroupsModule,
    MetadataModule,
    InventoryModule,
    PlanningModule,
    ErpModule,
    AiModule,
    UsersModule,
  ],
  controllers: [HealthController],
})
export class AppModule {}
