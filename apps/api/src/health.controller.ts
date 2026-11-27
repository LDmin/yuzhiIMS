import { Controller, Get } from "@nestjs/common";

@Controller("health")
export class HealthController {
  /**
   * 返回服务存活状态。
   */
  @Get()
  health() {
    return { ok: true };
  }
}
