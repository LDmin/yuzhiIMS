import { Global, Injectable, Module, OnModuleInit } from "@nestjs/common";
import { PrismaClient } from "../generated/prisma/client";
import { prismaClientOptions } from "./create-client";

@Injectable()
export class PrismaService extends PrismaClient implements OnModuleInit {
  /**
   * 使用驱动适配器构造数据库客户端。
   */
  constructor() {
    super(prismaClientOptions());
  }

  /**
   * 应用启动时建立数据库连接。
   */
  async onModuleInit() {
    await this.$connect();
  }
}

@Global()
@Module({
  providers: [PrismaService],
  exports: [PrismaService],
})
export class PrismaModule {}
